import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatFanSpeedDisplay,
  parseHardwareAlertFromRtdb,
  parsePillBoxFromRtdb,
  parseSensorsFromRtdb,
  serializePillBoxToRtdb,
} from './firebaseRtdbMapper.ts';
import { createSeedSmartHealthState } from './healthLogic.ts';
import { DEFAULT_DEVICE_ID } from './telemetryModeLogic.ts';

test('parseSensorsFromRtdb returns empty WAITING state when RTDB sensors node is null', () => {
  const res = parseSensorsFromRtdb(null);
  assert.equal(res.hasLiveData, false);
  assert.equal(res.environment.device_id, DEFAULT_DEVICE_ID);
  assert.equal(res.environment.aqi, 0);
  assert.equal(res.environment.temperature, 0);
  assert.equal(res.environment.humidity, 0);
  assert.equal(res.purifier.driverReady, false);
  assert.equal(res.purifier.on, false);
});

test('parseSensorsFromRtdb supports new temperature_c, humidity_percent, mq135_adc_raw, ir, and fan schema', () => {
  const res = parseSensorsFromRtdb(
    {
      temperature_c: 27.8,
      humidity_percent: 62,
      mq135_adc_raw: 1480,
      timestamp: new Date().toISOString(),
    },
    Date.now(),
    {
      irRaw: {
        tray1_detected: true,
        tray2_detected: false,
        tray3_detected: false,
        tray4_detected: false,
      },
      fanRaw: {
        mode: 'manual',
        requested_level: 2,
        driver_ready: true,
        actual_level: 2,
      },
    }
  );

  assert.equal(res.hasLiveData, true);
  assert.equal(res.environment.device_id, DEFAULT_DEVICE_ID);
  assert.equal(res.environment.temperature, 27.8);
  assert.equal(res.environment.humidity, 62);
  assert.equal(res.environment.mq135Adc, 1480);
  assert.equal(res.environment.hasDustSensor, false);
  assert.equal(res.environment.ir?.tray1_detected, true);
  assert.equal(res.environment.ir?.tray2_detected, false);
  assert.equal(res.purifier.driverReady, true);
  assert.equal(res.purifier.on, true);
  assert.equal(res.purifier.level, 2);
  assert.equal(formatFanSpeedDisplay(2), 'Trung bình');
});

test('parseSensorsFromRtdb does NOT claim active fan level when driver_ready is false', () => {
  const res = parseSensorsFromRtdb({
    temperature_c: 29.5,
    humidity_percent: 68,
    mq135_adc_raw: 2200,
    fan: {
      mode: 'auto',
      requested_level: 3,
      driver_ready: false,
    },
  });

  assert.equal(res.hasLiveData, true);
  assert.equal(res.purifier.driverReady, false);
  assert.equal(res.purifier.requestedLevel, 3);
  assert.equal(res.purifier.actualLevel, null);
  assert.equal(res.purifier.on, false);
  assert.match(res.purifier.levelLabel, /Chờ driver động cơ/);
});

test('parseSensorsFromRtdb suppresses legacy pm25 unless hasDustSensor === true', () => {
  const withoutFlag = parseSensorsFromRtdb({
    pm25: 42.6,
    aqi: 120,
    temperature: 28.4,
    humidity: 66,
    fanSpeed: 70,
    updatedAt: '09:15',
  });
  assert.equal(withoutFlag.hasLiveData, true);
  assert.equal(withoutFlag.environment.hasDustSensor, false);
  assert.equal(withoutFlag.environment.pm25, 0);
  assert.equal(withoutFlag.environment.aqi, 120);
  assert.equal(withoutFlag.environment.temperature, 28.4);
  assert.equal(withoutFlag.environment.humidity, 66);
  assert.equal(withoutFlag.environment.fanSpeed, 70);

  const withFlag = parseSensorsFromRtdb({
    hasDustSensor: true,
    pm25: 42.6,
    temperature_c: 28.4,
    humidity_percent: 66,
    mq135_adc_raw: 1200,
  });
  assert.equal(withFlag.environment.hasDustSensor, true);
  assert.equal(withFlag.environment.pm25, 42.6);
});

test('parsePillBoxFromRtdb maps 7 states including DISPENSED, DISPENSE_FAILED, MISSED, USER_CONFIRMED', () => {
  const res = parsePillBoxFromRtdb(
    {
      sang: {
        time: '07:00',
        medicineName: 'Thuốc A',
        quantity: '2 viên',
        dispenseState: 'DISPENSED',
        dispensedAt: '07:01',
        daUong: false,
      },
      trua: {
        time: '12:00',
        medicineName: 'Thuốc B',
        quantity: '1 viên',
        dispenseState: 'DISPENSE_FAILED',
        failureReason: 'Servo kẹt khay',
        daUong: false,
      },
      chieu: {
        time: '17:30',
        medicineName: 'Thuốc C',
        daUong: true,
        takenAt: '17:32',
      },
      toi: {
        time: '20:30',
        medicineName: 'Thuốc D',
        dispenseState: 'MISSED',
        daUong: false,
      },
    },
    []
  );

  assert.equal(res.doses[0].dispenseState, 'DISPENSED');
  assert.equal(res.doses[0].taken, false);
  assert.equal(res.doses[1].dispenseState, 'DISPENSE_FAILED');
  assert.equal(res.doses[1].failureReason, 'Servo kẹt khay');
  assert.equal(res.doses[2].dispenseState, 'USER_CONFIRMED');
  assert.equal(res.doses[2].taken, true);
  assert.equal(res.doses[3].dispenseState, 'MISSED');
  assert.equal(res.doses[3].taken, false);
});

test('serializePillBoxToRtdb writes sang/trua/chieu/toi with daUong and preserves extraSchedules', () => {
  const seed = createSeedSmartHealthState().doses;
  seed[0] = { ...seed[0], taken: true, takenAt: '07:05', dispenseState: 'USER_CONFIRMED' };
  const extra = {
    ...seed[0],
    id: 'tray-1-extra',
    time: '09:00',
    medicineName: 'Thuốc bổ mắt',
    dispenseState: 'WAITING' as const,
    taken: false,
    takenAt: undefined,
  };
  const serialized = serializePillBoxToRtdb([...seed, extra]) as Record<string, any>;

  assert.equal(serialized.device_id, DEFAULT_DEVICE_ID);
  assert.equal(serialized.sang.daUong, true);
  assert.equal(serialized.sang.dispenseState, 'USER_CONFIRMED');
  assert.equal(serialized.trua.daUong, false);
  assert.equal(serialized.extraSchedules.length, 1);

  const roundTrip = parsePillBoxFromRtdb(serialized, []);
  assert.equal(roundTrip.doses.length, 5);
  assert.equal(roundTrip.doses[0].taken, true);
  assert.equal(roundTrip.doses[0].dispenseState, 'USER_CONFIRMED');
});

test('parseHardwareAlertFromRtdb extracts isAlert and message cleanly', () => {
  const empty = parseHardwareAlertFromRtdb(null);
  assert.equal(empty.isAlert, false);
  assert.equal(empty.message, '');

  const active = parseHardwareAlertFromRtdb({
    isAlert: true,
    message: 'Người cao tuổi nhấn nút SOS trên hộp thuốc!',
    timestamp: '10:20',
    category: 'manual_sos',
    severity: 'critical',
    status: 'new',
    source: 'esp32-rtdb',
  });
  assert.equal(active.isAlert, true);
  assert.equal(active.device_id, DEFAULT_DEVICE_ID);
  assert.equal(active.category, 'manual_sos');
});
