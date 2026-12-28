#!/bin/sh
# Симулятор: включить Face ID и показывать «своё» лицо каждые 2 секунды (Ctrl+C — остановить).
xcrun simctl spawn booted notifyutil -s com.apple.BiometricKit.enrollmentChanged 1
xcrun simctl spawn booted notifyutil -p com.apple.BiometricKit.enrollmentChanged
while true; do xcrun simctl spawn booted notifyutil -p com.apple.BiometricKit_Sim.pearl.match; sleep 2; done
