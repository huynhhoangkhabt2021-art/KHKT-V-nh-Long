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
  });
  assert.equal(active.isAlert, true);
  assert.equal(active.message, 'Người cao tuổi nhấn nút SOS trên hộp thuốc!');
  assert.equal(active.timestamp, '10:20');
});
