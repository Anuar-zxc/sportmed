// E500 Lab — наш софт для браслета E500 (протокол Veepoo по BLE, без приложения производителя).
//
// Команды:  scan [сек] · info · hr [сек] · spo2 [сек] · hrv [сек] · ecg [сек] · steps · battery · history
//           settings (прочитать автоизмерения) · night-on (включить ночной HRV и температуру)
// Флаги:    --id <UUID>   подключиться к конкретному устройству (иначе — ближайший «E500»)
//           --out <файл>  сохранить сессию в JSON (для импорта в кабинет)
//
// Безопасность: инструмент отправляет только белый список команд (авторизация с PIN 0000 и
// синхронизация времени, батарея, шаги, замеры пульса/SpO2/HRV, чтение истории). Команды прошивки
// (OAD/DFU A2) и канал обновления JieLi (AE00/AE01) заблокированы в коде. Единственная запись
// настроек — night-on: два флага автоизмерений в пакете, который браслет сам прислал (sendSetting).
import CoreBluetooth
import Foundation

setvbuf(stdout, nil, _IONBF, 0)

let SVC = CBUUID(string: "F0080001-0451-4000-B000-000000000000")
let NOTIFY = CBUUID(string: "F0080002-0451-4000-B000-000000000000")
let WRITE = CBUUID(string: "F0080003-0451-4000-B000-000000000000")
let ALLOWED: Set<UInt8> = [0xA1, 0xA0, 0xA8, 0xD0, 0x80, 0x89, 0xDF, 0xE0, 0x93]   // всё остальное отправлять нельзя (DF/E0 — чтение истории и сна, 93 — замер ЭКГ)

func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }
func now() -> String { ISO8601DateFormatter.string(from: Date(), timeZone: .current, formatOptions: [.withInternetDateTime, .withFractionalSeconds]) }

struct Args {
    var cmd = "info"
    var seconds: Double = 30
    var id: UUID?
    var out: String?
    init() {
        var a = Array(CommandLine.arguments.dropFirst())
        if let i = a.firstIndex(of: "--id"), i + 1 < a.count { id = UUID(uuidString: a[i + 1]); a.removeSubrange(i...i + 1) }
        if let i = a.firstIndex(of: "--out"), i + 1 < a.count { out = a[i + 1]; a.removeSubrange(i...i + 1) }
        if let c = a.first { cmd = c }
        if a.count > 1, let s = Double(a[1]) { seconds = s }
        if cmd == "scan" && a.count < 2 { seconds = 12 }
    }
}

final class Lab: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    let args = Args()
    var central: CBCentralManager!
    var target: CBPeripheral?
    var writeChar: CBCharacteristic?
    var best: (p: CBPeripheral, rssi: Int)?
    var seen: [UUID: (name: String, rssi: Int, adv: [String: Any])] = [:]
    var session: [String: Any] = ["tool": "e500lab", "version": 1]
    var events: [[String: Any]] = []
    var readings: [[String: Any]] = []
    var authed = false
    var replies = 0          // ответы браслета на текущий замер (D0 / 80 / 89)
    // чтение истории: 5-минутные записи (DF) и сон (E0) за каждый хранимый день
    var watchDays = 3
    var hist: [String: Any] = [:]
    var histDay = 0
    var histPhase = ""
    var histLast = Date()
    var histPackets: [String] = []
    var histTimer: Timer?
    // настройки автоизмерений (пакеты B8: индекс 0 и 1 в байте 19)
    var settingsRead: [UInt8: [UInt8]] = [:]
    var settingWrites = 0
    var settingAcks = 0
    var ecgParts: [UInt8] = []
    var stage = "init"

    override init() {
        super.init()
        session["command"] = args.cmd
        session["started"] = now()
        central = CBCentralManager(delegate: self, queue: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 40) { [weak self] in
            guard let self, self.central.state != .poweredOn else { return }
            self.fail("Bluetooth недоступен (state=\(self.central.state.rawValue)). Разрешите доступ: Системные настройки → Конфиденциальность и безопасность → Bluetooth → E500 Lab")
        }
    }

    func log(_ type: String, _ fields: [String: Any] = [:]) {
        var e = fields; e["t"] = now(); e["type"] = type
        events.append(e)
        if let d = try? JSONSerialization.data(withJSONObject: e, options: [.sortedKeys]), let s = String(data: d, encoding: .utf8) { print(s) }
    }

    func fail(_ msg: String) { log("error", ["message": msg]); finish(code: 1) }

    func finish(code: Int32 = 0) {
        if let p = target, p.state == .connected {
            stopMeasurement()
            central.cancelPeripheralConnection(p)
        }
        if ["hr", "spo2", "hrv", "ecg"].contains(args.cmd) && replies == 0 {
            log("no_response", ["hint": "браслет не ответил на замер — эта модель, похоже, его не поддерживает (E500 молчит на разовый HRV)"])
        }
        let ecg = readings.filter { ($0["kind"] as? String) == "ecg" }
        if !ecg.isEmpty {
            let hrs = ecg.compactMap { $0["bpm"] as? Int }.sorted(), hrvs = ecg.compactMap { $0["hrv"] as? Int }.sorted()
            var s: [String: Any] = ["kind": "ecg", "n": ecg.count, "bpm_median": hrs[hrs.count / 2]]
            if !hrvs.isEmpty { s["hrv_median"] = hrvs[hrvs.count / 2]; s["hrv_values"] = hrvs.count }
            log("summary", s); session["summary_ecg"] = s
        }
        // итог замера: медиана последней трети значений (первые ~25 с браслет настраивает датчик)
        for kind in ["hr", "spo2", "hrv"] {
            let key = kind == "hr" ? "bpm" : kind == "spo2" ? "percent" : "ms"
            let vals = readings.filter { ($0["kind"] as? String) == kind }.compactMap { $0[key] as? Int }
            if vals.isEmpty { continue }
            let tail = Array(vals.suffix(vals.count > 6 ? Int((Double(vals.count) / 3).rounded(.up)) : vals.count)).sorted()
            let med = tail.count % 2 == 1 ? Double(tail[tail.count / 2]) : Double(tail[tail.count / 2 - 1] + tail[tail.count / 2]) / 2
            let s: [String: Any] = ["kind": kind, "value": Int(med.rounded()), "n": vals.count, "min": vals.min()!, "max": vals.max()!]
            log("summary", s)
            session["summary_\(kind)"] = s
        }
        session["finished"] = now()
        session["events"] = events
        session["readings"] = readings
        if let path = args.out, let d = try? JSONSerialization.data(withJSONObject: session, options: [.prettyPrinted, .sortedKeys]) {
            try? d.write(to: URL(fileURLWithPath: path))
            print("сессия сохранена: \(path)")
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { exit(code) }
    }

    // MARK: central

    func centralManagerDidUpdateState(_ c: CBCentralManager) {
        switch c.state {
        case .poweredOn:
            if let id = args.id, let p = c.retrievePeripherals(withIdentifiers: [id]).first, args.cmd != "scan" {
                log("connecting", ["id": id.uuidString, "via": "known-id"]); connect(p); return
            }
            log("scan_start", ["seconds": args.cmd == "scan" ? args.seconds : 10])
            c.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
            let wait = args.cmd == "scan" ? args.seconds : 10
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) { self.scanDone() }
        case .unauthorized: fail("нет разрешения на Bluetooth: Системные настройки → Конфиденциальность и безопасность → Bluetooth → включите E500 Lab")
        case .poweredOff: fail("Bluetooth выключен")
        case .unsupported: fail("Bluetooth LE не поддерживается")
        default: break
        }
    }

    func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData adv: [String: Any], rssi: NSNumber) {
        let name = (adv[CBAdvertisementDataLocalNameKey] as? String) ?? p.name ?? ""
        seen[p.identifier] = (name, rssi.intValue, adv)
        let match = args.id.map { $0 == p.identifier } ?? name.uppercased().hasPrefix("E500")
        if match, rssi.intValue < 0, best == nil || rssi.intValue > best!.rssi { best = (p, rssi.intValue) }
        if match && args.cmd != "scan" && args.id != nil { scanDone() }
    }

    func scanDone() {
        guard central.isScanning else { return }
        central.stopScan()
        if args.cmd == "scan" {
            for (id, v) in seen.sorted(by: { $0.value.rssi > $1.value.rssi }) {
                var f: [String: Any] = ["id": id.uuidString, "name": v.name, "rssi": v.rssi]
                if let s = v.adv[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] { f["services"] = s.map { $0.uuidString } }
                if let m = v.adv[CBAdvertisementDataManufacturerDataKey] as? Data { f["mfg"] = hex(m) }
                log("device", f)
            }
            log("scan_done", ["count": seen.count, "e500": best.map { $0.p.identifier.uuidString } ?? NSNull()])
            finish(); return
        }
        guard let b = best else { fail("браслет E500 не найден рядом. Он включён и не подключён к телефону (GBand)?"); return }
        log("connecting", ["id": b.p.identifier.uuidString, "rssi": b.rssi])
        connect(b.p)
    }

    func connect(_ p: CBPeripheral) {
        target = p; p.delegate = self
        session["device_id"] = p.identifier.uuidString
        central.connect(p, options: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { if p.state != .connected { self.fail("не удалось подключиться за 15 с") } }
    }

    func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) {
        log("connected", ["name": p.name ?? ""])
        p.discoverServices([SVC])
    }

    func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) { fail("ошибка подключения: \(error?.localizedDescription ?? "?")") }

    func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        if stage != "done" { log("disconnected", ["error": error?.localizedDescription ?? ""]) }
    }

    // MARK: peripheral

    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        guard let s = p.services?.first(where: { $0.uuid == SVC }) else { fail("на устройстве нет сервиса Veepoo F0080001"); return }
        p.discoverCharacteristics([NOTIFY, WRITE], for: s)
    }

    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
        writeChar = s.characteristics?.first { $0.uuid == WRITE }
        guard let n = s.characteristics?.first(where: { $0.uuid == NOTIFY }), writeChar != nil else { fail("нет характеристик F0080002/F0080003"); return }
        p.setNotifyValue(true, for: n)
    }

    func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor ch: CBCharacteristic, error: Error?) {
        if let error { fail("подписка на уведомления: \(error.localizedDescription)"); return }
        authorize()
    }

    func send(_ bytes: [UInt8], _ purpose: String) {
        guard let first = bytes.first, ALLOWED.contains(first), let p = target, let w = writeChar else {
            log("blocked", ["purpose": purpose, "hex": hex(Data(bytes))]); return
        }
        let d = Data(bytes)
        p.writeValue(d, for: w, type: w.properties.contains(.write) ? .withResponse : .withoutResponse)
        log("tx", ["purpose": purpose, "hex": hex(d)])
    }

    func authorize() {
        stage = "auth"
        let cal = Calendar.current, d = Date()
        let c = cal.dateComponents([.year, .month, .day, .hour, .minute, .second], from: d)
        let tz = TimeZone.current.secondsFromGMT(for: d) / 900
        var b = [UInt8](repeating: 0, count: 20)
        b[0] = 0xA1                                  // PIN 0000 в байтах 1–2, режим проверки — байт 3 = 0
        b[4] = UInt8((c.year! >> 8) & 0xFF); b[5] = UInt8(c.year! & 0xFF)
        b[6] = UInt8(c.month!); b[7] = UInt8(c.day!); b[8] = UInt8(c.hour!); b[9] = UInt8(c.minute!); b[10] = UInt8(c.second!)
        b[11] = 1; b[12] = 1; b[13] = UInt8(truncatingIfNeeded: tz)
        send(b, "auth_pin_0000_and_sync_time")
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { if !self.authed { self.fail("браслет не принял авторизацию с PIN 0000 — возможно, он привязан к телефону (GBand) или PIN изменён") } }
    }

    func peripheral(_ p: CBPeripheral, didWriteValueFor ch: CBCharacteristic, error: Error?) {
        if let error { log("write_error", ["message": error.localizedDescription]) }
    }

    func peripheral(_ p: CBPeripheral, didUpdateValueFor ch: CBCharacteristic, error: Error?) {
        guard let v = ch.value, let h = v.first else { return }
        let b = [UInt8](v)
        if h == 0xD0 || h == 0x80 || h == 0x89 || h == 0x93 { replies += 1 }
        switch h {
        case 0x93 where b.count >= 20 && b[1] == 1:
            // ЭКГ (как в SDK Veepoo): байт 3 — тип пакета: 0 частота, 1 состояние раз в секунду, 2 итог, 3 сбой, 4 конец
            let st = Int8(bitPattern: b[4])
            switch b[3] {
            case 0: log("ecg_info", ["hex": hex(v), "frequency": Int(b[5]) << 8 | Int(b[4]), "draw_frequency": Int(b[7]) << 8 | Int(b[6])])
            case 1:
                let wear = Int(b[12])
                var f: [String: Any] = ["hex": hex(v), "device_state": Int(st), "hr": Int(b[5]), "hr_avg": Int(b[6]), "hrv": Int(b[7]), "rr": Int(b[8]), "rr_avg6s": Int(b[9]),
                                        "br": Int(b[10]), "br_avg": Int(b[11]), "lead_ok": wear == 0, "qtc": Int(b[15]) << 8 | Int(b[14]), "progress": Int(b[19])]
                if st == -4 { f["hint"] = "браслет не на руке" } else if st == -3 || st == 2 { f["hint"] = "браслет на зарядке" } else if wear != 0 { f["hint"] = "нет контакта: коснитесь пальцем другой руки металлической площадки браслета" }
                log("ecg_state", f)
                if wear == 0, (30...210).contains(Int(b[6])) {
                    var r: [String: Any] = ["kind": "ecg", "bpm": Int(b[6])]
                    if b[7] != 255 && b[7] != 0 { r["hrv"] = Int(b[7]) }
                    if b[9] != 0 { r["rr"] = Int(b[9]) }
                    reading(r, raw: v)
                }
            case 2:
                let r: [String: Any] = ["kind": "ecg_result", "bpm": Int(b[13]), "breath": Int(b[14]), "hrv": Int(b[15]), "qt": Int(b[17]) << 8 | Int(b[16]),
                                        "lead": Int(b[4]), "result8": (5...12).map { Int(b[$0]) }, "progress": Int(b[19])]
                reading(r, raw: v); session["ecg_result"] = r
            case 5:
                // итог ЭКГ частями: байт 4 — номер части, 5 — всего; полезные байты 6–19 (как в SDK, EcgDiagnosis)
                if b[4] == 1 { ecgParts = [] }
                ecgParts.append(contentsOf: b[6..<20])
                log("ecg_part", ["hex": hex(v), "part": Int(b[4]), "of": Int(b[5])])
                if b[4] == b[5] && ecgParts.count >= 68 {
                    let p = ecgParts
                    func le(_ i: Int, _ n: Int) -> Int { (0..<n).reduce(0) { $0 | Int(p[i + $1]) << (8 * $1) } }
                    // показатели ритма + автоматическая оценка браслета (не диагноз: алгоритм производителя не проверен)
                    let codes = [11, 12, 13, 14, 21, 22, 23, 33, 34, 42, 52, 63, 64]
                    var rhythm: [[String: Int]] = []
                    for i in 0..<8 { for j in 0..<4 { let lvl = Int(p[1 + i] >> (6 - 2 * j)) & 3, code = (i + 1) * 10 + j + 1; if lvl > 0 && codes.contains(code) { rhythm.append(["code": code, "level": lvl]) } } }
                    let assessment: [String: Any] = ["note": "оценка браслета, не диагноз — нужна консультация врача", "rhythm": rhythm,
                                                     "heart_risk": Int(p[14]), "stress": Int(p[15]), "fatigue": Int(p[16]), "myocarditis": Int(p[17]), "chd": Int(p[18]), "atherosclerosis": Int(p[19])]
                    let r: [String: Any] = ["kind": "ecg_result", "bpm": Int(p[9]), "hrv_index": Int(p[11]), "qt_ms": le(12, 2), "qrs_ms": le(52, 2),
                                            "sdnn_ms": le(60, 4), "rmssd_ms": le(64, 4), "lead": Int(p[0]), "band_assessment": assessment]
                    reading(r, raw: Data(p)); session["ecg_result"] = r
                }
            case 3: log("ecg_failed", ["hex": hex(v)])
            case 4: log("ecg_done", ["hex": hex(v)])
            default: log("ecg_rx", ["hex": hex(v)])
            }
        case 0xA1 where b.count >= 10:
            let status = Int(b[3])
            var f: [String: Any] = ["hex": hex(v), "status": status, "device_number": Int(b[4]) << 8 | Int(b[5]),
                                    "firmware": String(format: "%02x.%02x.%02x", b[6], b[7], b[8])]
            if b.count >= 18 { f["mac"] = (0..<6).map { String(format: "%02X", b[12 + $0]) }.joined(separator: ":") }
            log("auth", f)
            if (status == 1 || status == 6) && !authed { authed = true; session["device"] = f; run() }
        case 0xA7 where b.count >= 20 && b[19] == 2:
            if b[2] > 0 { watchDays = Int(b[2]) }
            log("caps", ["hex": hex(v), "days": Int(b[2]), "hrv_type": Int(b[8]), "sport": b[5] != 0, "origin_protocol": Int(b[10])])
            var fp = (session["function_packets"] as? [String]) ?? []; fp.append(hex(v)); session["function_packets"] = fp
        case 0xDF where histPhase == "df":
            histLast = Date(); histPackets.append(hex(v))
            if histPackets.count % 100 == 0 { log("history_progress", ["day": histDay, "packets": histPackets.count]) }
            if b.count >= 3 && b[1] == 0xFF && b[2] == 0xFF { histStep() }
        case 0xE0 where histPhase == "e0":
            histLast = Date(); histPackets.append(hex(v))
            if b.count >= 2 && b[1] == 0 { histStep() }
        case 0xB8 where b.count >= 20:
            log("function_packet", ["hex": hex(v)])
            var fp = (session["function_packets"] as? [String]) ?? []; fp.append(hex(v)); session["function_packets"] = fp
            if b[1] == 2 { settingsRead[b[19]] = b }                 // 2 = чтение, 1 = ответ на запись
            log(b[1] == 1 ? "settings_written" : "settings", decodeSettings(b))
            if b[1] == 1 && stage == "night-on" { settingAcks += 1; if settingAcks >= settingWrites { next() } }
        case 0xA7, 0xAD, 0xB8:
            log("function_packet", ["hex": hex(v)])
            var fp = (session["function_packets"] as? [String]) ?? []; fp.append(hex(v)); session["function_packets"] = fp
        case 0xA0 where b.count >= 8:
            let r: [String: Any] = ["kind": "battery", "percent": Int(b[6]), "percent_supported": b[5] == 1, "level": Int(b[4]), "state": Int(b[3]), "low": b[7] == 2]
            reading(r, raw: v)
            if args.cmd == "battery" || args.cmd == "info" { next() }
        case 0xA8 where b.count >= 6:
            var steps = 0
            if b[5] == 0 { let s = UInt32(b[1]) << 24 | UInt32(b[2]) << 16 | UInt32(b[3]) << 8 | UInt32(b[4]); steps = s == 0xFFFF_FFFF ? 0 : Int(s) }
            reading(["kind": "steps", "steps": steps], raw: v)
            if args.cmd == "steps" || args.cmd == "info" { next() }
        case 0xD0:
            let bpm = b.count > 1 ? Int(b[1]) : 0, st = b.count > 5 ? Int(b[5]) : 0
            if st != 0 && st != 2 && st != 3 { log("hr_busy", ["hex": hex(v)]) }
            else if bpm == 1 || bpm == 2 {
                // браслет сам прекращает замер, если не чувствует кожу — перезапускаем, пока идёт окно замера
                log("hr_not_worn", ["hex": hex(v), "hint": "наденьте браслет плотнее, датчиком к коже"])
                if stage == "hr" {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                        guard self.stage == "hr" else { return }
                        var s = [UInt8](repeating: 0, count: 20); s[0] = 0xD0; s[1] = 1
                        self.send(s, "restart_hr")
                    }
                }
            }
            else if (30...210).contains(bpm) { reading(["kind": "hr", "bpm": bpm], raw: v) }
            else { log("hr_wait", ["hex": hex(v)]) }
        case 0x80 where b.count >= 4:
            let value = Int(b[3]), checking = b.count > 4 && (b[4] == 1 || b[4] == 2)
            if b[1] == 0 { log("spo2_unsupported", ["hex": hex(v)]); next(); return }
            if value == 1 { log("spo2_not_worn", ["hex": hex(v)]) }
            else if checking { log("spo2_progress", ["progress": b.count > 5 ? Int(b[5]) : 0, "hex": hex(v)]) }
            else if (70...100).contains(value) {
                var r: [String: Any] = ["kind": "spo2", "percent": value]
                if b.count >= 8, b[6] == 6 { r["bpm"] = Int(b[7]) }
                reading(r, raw: v)
            } else { log("spo2_wait", ["hex": hex(v)]) }
        case 0x89 where b.count >= 5 && b[1] == 7:
            if b[2] == 1 {
                switch b[3] {
                case 0: reading(["kind": "hrv", "ms": Int(b[4])], raw: v)
                case 4: log("hrv_not_worn", ["hex": hex(v)])
                case 2: log("hrv_low_battery", ["hex": hex(v)])
                default: log("hrv_busy", ["hex": hex(v)])
                }
            } else if b[2] == 2 { log("hrv_stopped") }
        default:
            log("rx", ["hex": hex(v)])
        }
    }

    func historyDF() {
        histPhase = "df"; histPackets = []; histLast = Date()
        var b = [UInt8](repeating: 0, count: 20); b[0] = 0xDF; b[1] = 1; b[2] = 0; b[3] = UInt8(histDay)
        send(b, "read_5min_day_\(histDay)")
        armIdle(6)
    }

    func historyE0() {
        histPhase = "e0"; histPackets = []; histLast = Date()
        send([0xE0, UInt8(histDay)], "read_sleep_day_\(histDay)")
        armIdle(5)
    }

    func armIdle(_ seconds: Double) {
        histTimer?.invalidate()
        histTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            guard let self else { return }
            if Date().timeIntervalSince(self.histLast) > seconds { self.histStep() }
        }
    }

    func histStep() {
        histTimer?.invalidate(); histTimer = nil
        hist["day\(histDay)_\(histPhase)"] = histPackets
        log("history_part", ["day": histDay, "part": histPhase == "df" ? "5min" : "sleep", "packets": histPackets.count])
        if histPhase == "df" { historyE0(); return }
        histDay += 1
        if histDay < watchDays { historyDF(); return }
        histPhase = ""
        session["history"] = hist
        next()
    }

    func reading(_ r: [String: Any], raw: Data) {
        var x = r; x["t"] = now(); x["hex"] = hex(raw)
        readings.append(x)
        log("reading", x)
    }

    // MARK: настройки автоизмерений
    // Пакет B8 (как в SDK Veepoo): байт 1 — 2 чтение / 1 запись, байт 19 — индекс пакета.
    // Значения функций: 0 — не поддерживается, 1 — включено, 2 — выключено.
    func decodeSettings(_ b: [UInt8]) -> [String: Any] {
        func st(_ x: UInt8) -> String { x == 1 ? "on" : x == 2 ? "off" : x == 0 ? "unsupported" : "unknown(\(x))" }
        var f: [String: Any] = ["index": Int(b[19]), "hex": hex(Data(b))]
        if b[19] == 0 {
            f["auto_hr"] = st(b[4]); f["auto_bp"] = st(b[5]); f["low_spo2_alert"] = st(b[10])
            f["wear_detect"] = st(b[11]); f["auto_hrv"] = st(b[12]); f["ppg"] = st(b[16])
        } else if b[19] == 1 {
            f["auto_temperature"] = st(b[4]); f["temperature_unit"] = b[5] == 1 ? "C" : "F?"
            f["stress"] = st(b[9]); f["blood_glucose"] = st(b[7])
        }
        return f
    }

    // Включает ночной HRV (пакет 0, байт 12) и автоизмерение температуры (пакет 1, байт 4).
    // Берём пакет, который браслет сам прислал, и меняем только флаг записи и нужный байт —
    // остальные настройки браслета остаются как были.
    func nightOn() {
        stage = "night-on"
        guard let p0 = settingsRead[0], let p1 = settingsRead[1] else { fail("браслет не прислал свои настройки (B8) — запись отменена"); return }
        var writes: [([UInt8], String)] = []
        if p0[12] == 2 { var w = p0; w[1] = 1; w[12] = 1; writes.append((w, "enable_auto_hrv")) }
        else { log("already", ["auto_hrv": p0[12] == 1 ? "on" : "unsupported"]) }
        if p1[4] == 2 { var w = p1; w[1] = 1; w[4] = 1; writes.append((w, "enable_auto_temperature")) }
        else { log("already", ["auto_temperature": p1[4] == 1 ? "on" : "unsupported"]) }
        if writes.isEmpty { next(); return }
        settingWrites = writes.count
        for (i, (w, purpose)) in writes.enumerated() {
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * 0.8) { self.sendSetting(w, purpose) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
            if self.stage == "night-on" { self.log("settings_no_ack", ["acks": self.settingAcks, "writes": self.settingWrites]); self.next() }
        }
    }

    func sendSetting(_ bytes: [UInt8], _ purpose: String) {
        // единственная запись настроек: только B8, только 20 байт, только пакет, полученный от браслета
        guard bytes.count == 20, bytes[0] == 0xB8, bytes[1] == 1, let orig = settingsRead[bytes[19]],
              zip(bytes, orig).enumerated().filter({ $0.element.0 != $0.element.1 }).allSatisfy({ (bytes[19] == 0 ? [1, 12] : [1, 4]).contains($0.offset) }),
              let p = target, let w = writeChar else { log("blocked", ["purpose": purpose, "hex": hex(Data(bytes))]); return }
        p.writeValue(Data(bytes), for: w, type: w.properties.contains(.write) ? .withResponse : .withoutResponse)
        log("tx", ["purpose": purpose, "hex": hex(Data(bytes))])
    }

    // MARK: сценарии

    var queue: [() -> Void] = []
    func next() { if queue.isEmpty { stage = "done"; finish() } else { queue.removeFirst()() } }

    func measure(_ start: [UInt8], _ name: String) {
        stage = name
        send(start, "start_\(name)")
        DispatchQueue.main.asyncAfter(deadline: .now() + args.seconds) { self.stopMeasurement(); self.next() }
    }

    func stopMeasurement() {
        switch stage {
        case "hr": send([0xD0, 0x00], "stop_hr")
        case "spo2": send([0x80, 0x02, 0x02], "stop_spo2")
        case "hrv": var b = [UInt8](repeating: 0, count: 20); b[0] = 0x89; b[1] = 7; b[2] = 2; send(b, "stop_hrv")
        case "ecg": var b = [UInt8](repeating: 0, count: 20); b[0] = 0x93; b[1] = 1; b[2] = 2; send(b, "stop_ecg")
        default: break
        }
        if ["hr", "spo2", "hrv", "ecg"].contains(stage) { stage = "between" }
    }

    func run() {
        var hrStart = [UInt8](repeating: 0, count: 20); hrStart[0] = 0xD0; hrStart[1] = 1
        var hrvStart = [UInt8](repeating: 0, count: 20); hrvStart[0] = 0x89; hrvStart[1] = 7; hrvStart[2] = 1
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {   // даём браслету отправить пакеты возможностей
            switch self.args.cmd {
            case "battery": self.send([0xA0, 0x00], "battery")
            case "steps": self.send([0xA8, 0x00], "steps")
            case "info":
                self.queue = [{ self.send([0xA8, 0x00], "steps") }]
                self.send([0xA0, 0x00], "battery")
            case "hr": self.measure(hrStart, "hr")
            case "spo2": self.measure([0x80, 0x01, 0x02], "spo2")
            case "hrv": self.measure(hrvStart, "hrv")
            case "ecg":   // 93 01 01 00: старт ЭКГ без кривой (только пульс, HRV, дыхание, QT)
                var s = [UInt8](repeating: 0, count: 20); s[0] = 0x93; s[1] = 1; s[2] = 1
                self.measure(s, "ecg")
            case "history": self.stage = "history"; self.histDay = 0; self.historyDF()
            case "settings": self.stage = "done"; self.finish()          // настройки уже пришли после авторизации
            case "night-on": self.nightOn()
            default: self.fail("неизвестная команда \(self.args.cmd)")
            }
        }
    }
}

let lab = Lab()
signal(SIGINT, SIG_IGN)
let sig = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
sig.setEventHandler { lab.log("interrupted"); lab.finish() }
sig.resume()
withExtendedLifetime(lab) { RunLoop.main.run() }
