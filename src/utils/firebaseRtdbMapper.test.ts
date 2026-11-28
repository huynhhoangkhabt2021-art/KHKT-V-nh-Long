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

test('parseSensorsFromRtdb returns empty waiting state when RTDB sensors node is null', () => {
  const res = parseSensorsFromRtdb(null);
  assert.equal(res.hasLiveData, false);
  assert.equal(res.environment.aqi, 0);
  assert.equal(res.environment.pm25, 0);
  assert.equal(res.environment.temperature, 0);
  assert.equal(res.environment.humidity, 0);
  assert.equal(res.environment.source, 'firebase-rtdb');
});

test('parseSensorsFromRtdb parses pm25, aqi, temperature, humidity, and fanSpeed cleanly', () => {
  const res = parseSensorsFromRtdb({
    pm25: 42.6,
    aqi: 120,
    temperature: 28.4,
    humidity: 66,
    fanSpeed: 70,
    updatedAt: '09:15',
  });
  assert.equal(res.hasLiveData, true);
  assert.equal(res.environment.pm25, 42.6);
  assert.equal(res.environment.aqi, 120);
  assert.equal(res.environment.temperature, 28.4);
  assert.equal(res.environment.humidity, 66);
  assert.equal(res.environment.fanSpeed, 70);
  assert.equal(res.environment.updatedAt, '09:15');
  assert.equal(res.purifier.on, true);
  assert.equal(res.purifier.level, 2);
  assert.equal(formatFanSpeedDisplay(70), '70%');
});

test('parsePillBoxFromRtdb maps sang/trua/chieu/toi and daUong field accurately', () => {
  const template = createSeedSmartHealthState().doses;
  const res = parsePillBoxFromRtdb(
    {
      sang: {
        gio: '06:45',
        tenThuoc: 'Thuốc huyết áp sáng',
        luuY: 'Uống sau ăn sáng',
        daUong: true,
        takenAt: '06:48',
      },
      trua: {
        time: '12:00',
        medicineName: 'Vitamin D3',
        preMealNote: 'Ăn no trước khi uống',
        daUong: false,
      },
      chieu: {
        time: '17:30',
        medicineName: 'Thuốc tiểu đường',
        daUong: false,
      },
      toi: {
        time: '20:30',
        medicineName: 'Hoạt huyết',
        daUong: false,
      },
    },
    template
  );

  assert.equal(res.hasLiveData, true);
  assert.equal(res.doses.length, 4);
  assert.equal(res.doses[0].period, 'Sáng');
  assert.equal(res.doses[0].time, '06:45');
  assert.equal(res.doses[0].medicineName, 'Thuốc huyết áp sáng');
  assert.equal(res.doses[0].taken, true);
  assert.equal(res.doses[0].takenAt, '06:48');
  assert.equal(res.doses[1].taken, false);
});

test('serializePillBoxToRtdb writes sang/trua/chieu/toi with daUong and preserves extraSchedules', () => {
  const seed = createSeedSmartHealthState().doses;
  seed[0] = { ...seed[0], taken: true, takenAt: '07:05' };
  const extra = {
    ...seed[0],
    id: 'tray-1-extra',
    time: '09:00',
    medicineName: 'Thuốc bổ mắt',
    taken: false,
    takenAt: undefined,
  };
  const serialized = serializePillBoxToRtdb([...seed, extra]) as Record<
    string,
    any
  >;

  assert.equal(serialized.sang.daUong, true);
  assert.equal(serialized.sang.taken, true);
  assert.equal(serialized.trua.daUong, false);
  assert.equal(serialized.chieu.daUong, false);
  assert.equal(serialized.toi.daUong, false);
  assert.equal(serialized.extraSchedules.length, 1);
  assert.equal(serialized.extraSchedules[0].medicineName, 'Thuốc bổ mắt');

  const roundTrip = parsePillBoxFromRtdb(serialized, []);
  assert.equal(roundTrip.doses.length, 5);
  assert.equal(roundTrip.doses[0].taken, true);
  assert.equal(roundTrip.doses[4].medicineName, 'Thuốc bổ mắt');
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
    device_id: 'esp32-node-01',
    source: 'esp32-rtdb',
  });
  assert.equal(active.isAlert, true);
  assert.equal(active.message, 'Người cao tuổi nhấn nút SOS trên hộp thuốc!');
  assert.equal(active.timestamp, '10:20');
  assert.equal(active.category, 'manual_sos');
  assert.equal(active.severity, 'critical');
  assert.equal(active.status, 'new');
  assert.equal(active.device_id, 'esp32-node-01');
});

test('parseSensorsFromRtdb never manufactures PM2.5 from MQ-135 and leaves receivedAtMs undefined when timestamp is missing', () => {
  const res = parseSensorsFromRtdb({
    device_id: 'esp32-living-room',
    mq135Adc: 1620,
    aqi: 95,
    temperature: 29.5,
    humidity: 68,
    fanLevel: 2,
    fanMode: 'manual',
    updatedAt: '09:15',
  });

  assert.equal(res.environment.hasDustSensor, false);
  assert.equal(res.environment.pm25, 0);
  assert.equal(res.environment.mq135Adc, 1620);
  assert.equal(res.environment.device_id, 'esp32-living-room');
  assert.equal(res.environment.fanMode, 'manual');
  assert.equal(res.purifier.level, 2);
  // Missing explicit epoch/ISO timestamp -> receivedAtMs stays undefined so stale packets show OFFLINE
  assert.equal(res.environment.receivedAtMs, undefined);
});

test('parseSensorsFromRtdb accepts fresh ISO timestamp and explicit hasDustSensor=false override', () => {
  const nowIso = new Date().toISOString();
  const res = parseSensorsFromRtdb({
    device_id: 'esp32-smart-02',
    timestamp: nowIso,
    mq135Adc: 780,
    aqi: 42,
    pm25: 99,
    hasDustSensor: false,
    temperature: 26.2,
    humidity: 55,
    online: true,
    source: 'esp32-rtdb',
  });

  assert.equal(res.environment.hasDustSensor, false);
  assert.equal(res.environment.pm25, 0);
  assert.ok(typeof res.environment.receivedAtMs === 'number');
  assert.equal(res.explicitOnline, true);
  assert.equal(res.environment.source, 'esp32-rtdb');
});

test('parsePillBoxFromRtdb differentiates dispensed (chưa uống) vs confirmed_taken (đã uống) and failed', () => {
  const res = parsePillBoxFromRtdb(
    {
      sang: {
        time: '07:00',
        medicineName: 'Thuốc A',
        quantity: '2 viên',
        dispenseState: 'dispensed',
        dispensedAt: '07:01',
        daUong: false,
      },
      trua: {
        time: '12:00',
        medicineName: 'Thuốc B',
        quantity: '1 viên',
        dispenseState: 'failed',
        failureReason: 'Servo kẹt khay',
        daUong: false,
      },
      chieu: {
        time: '17:30',
        medicineName: 'Thuốc C',
        daUong: true,
        takenAt: '17:32',
      },
    },
    []
  );

  assert.equal(res.doses[0].dispenseState, 'dispensed');
  assert.equal(res.doses[0].taken, false);
  assert.equal(res.doses[0].quantity, '2 viên');
  assert.equal(res.doses[1].dispenseState, 'failed');
  assert.equal(res.doses[1].failureReason, 'Servo kẹt khay');
  assert.equal(res.doses[2].dispenseState, 'confirmed_taken');
  assert.equal(res.doses[2].taken, true);
});

