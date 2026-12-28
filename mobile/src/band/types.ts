/* Типы для band.js — только то, что используют экраны приложения. */
export type BandStatus = 'idle' | 'connecting' | 'connected';
export type MeasureKind = 'hr' | 'spo2' | 'ecg' | 'hrv';

export interface EcgSummary {
  kind: 'ecg'; t: number; value: number; bpm?: number; rmssd?: number; sdnn?: number; qt?: number; qrs?: number; hrvIndex?: number;
  assessment?: { rhythm: { code: number; level: number }[]; heartRisk?: number; stress?: number; fatigue?: number; myocarditis?: number; chd?: number; atherosclerosis?: number };
}
export interface MeasureSummary { kind: MeasureKind; t: number; value: number; min?: number; max?: number; unit: string; title: string; rmssd?: number; sdnn?: number }

/** Так ЭКГ отдаёт band.js: интервалы и отметки ритма лежат внутри ecg. В журнал кладём разложенным (flatEcg). */
export interface RawEcg { kind: 'ecg'; t: number; value: number; rmssd?: number; sdnn?: number; ecg?: Omit<EcgSummary, 'kind' | 't' | 'value'> }

/** Итоги одного дня из истории браслета (summarizeDay в band.js). */
export interface BandDay {
  date: string;
  summary: { steps: number; restingHr: number | null; nightHr: number | null; nightSpo2: number | null; nightSpo2Min?: number | null; nightTemp: number | null; nightHrvIndex: number | null; wornHours: number | null };
}

export interface BandState {
  status: BandStatus;
  device: { name: string; id: string; firmware?: string; mac?: string; number?: number } | null;
  battery: number | null;
  steps: number | null;
  measuring: { kind: MeasureKind; started: number; seconds: number; progress: number } | null;
  live: number | null;
  samples: number[];
  hint: string;
  results: (MeasureSummary | RawEcg)[];
  error: string;
  settings: { autoHr?: string; autoBp?: string; autoHrv?: string; autoTemp?: string } | null;
  history: { status: 'reading' | 'done' | 'error'; at?: number; day?: number; total?: number; days?: BandDay[]; error?: string } | null;
}

export interface ASPBandApi {
  KINDS: Record<MeasureKind, { title: string; unit: string; seconds: number }>;
  supported(): boolean;
  connect(): Promise<BandState>;
  disconnect(): void;
  measure(kind: MeasureKind, seconds?: number): Promise<unknown>;
  stop(): unknown;
  refresh(): Promise<unknown>;
  readHistory(): Promise<unknown>;
  nightOn(): Promise<unknown>;
  state(): BandState;
  on(f: (s: BandState) => void): () => void;
}
