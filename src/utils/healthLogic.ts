import type {
  AutoPurifierStatus,
  DataMode,
  DayPeriod,
  EnvironmentReading,
  HealthTone,
  MedicalRecordProfile,
  MedicationDose,
  SmartHealthState,
  SosContact,
} from '../types/health';

export const DAY_PERIODS: DayPeriod[] = ['Sáng', 'Trưa', 'Chiều', 'Tối'];

export const PERIOD_TRAY_MAP: Record<DayPeriod, 1 | 2 | 3 | 4> = {
  Sáng: 1,
  Trưa: 2,
  Chiều: 3,
  Tối: 4,
};

export function getTrayNumberForPeriod(period: DayPeriod): 1 | 2 | 3 | 4 {
  return PERIOD_TRAY_MAP[period] ?? 1;
}

export function parseTimeToMinutes(timeStr: string): number {
  const parts = timeStr.trim().split(':');
  if (parts.length !== 2) return 0;
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return 0;
  return (
    Math.max(0, Math.min(23, hours)) * 60 +
    Math.max(0, Math.min(59, minutes))
  );
}

export function formatClockTime(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getAllTraysSorted(doses: MedicationDose[]): MedicationDose[] {
  return [...doses].sort((a, b) => {
    if (a.trayNumber !== b.trayNumber) return a.trayNumber - b.trayNumber;
    return parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time);
  });
}

export function getNextPriorityDose(
  doses: MedicationDose[]
): MedicationDose | null {
  const pending = doses.filter((dose) => !dose.taken);
  if (pending.length === 0) return null;
  return [...pending].sort(
    (a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time)
  )[0];
}

export function groupDosesByPeriod(
  doses: MedicationDose[]
): Record<DayPeriod, MedicationDose[]> {
  const grouped: Record<DayPeriod, MedicationDose[]> = {
    Sáng: [],
    Trưa: [],
    Chiều: [],
    Tối: [],
  };
  const sorted = [...doses].sort(
    (a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time)
  );
  for (const dose of sorted) {
    if (grouped[dose.period]) {
      grouped[dose.period].push(dose);
    }
  }
  return grouped;
}

export function findDueTrayAlarms(
  doses: MedicationDose[],
  currentHHMM: string
): MedicationDose[] {
  return doses.filter(
    (dose) => !dose.taken && !dose.alarmActive && dose.time === currentHHMM
  );
}

export function evaluateAirQuality(aqi: number): {
  label: string;
  tone: HealthTone;
  advice: string;
} {
  if (aqi <= 50) {
    return {
      label: 'Trong lành (Tốt)',
      tone: 'safe',
      advice:
        'Không khí phòng sạch sẽ. Máy lọc tự động tạm nghỉ để tiết kiệm điện năng.',
    };
  }
  if (aqi <= 100) {
    return {
      label: 'Ô nhiễm nhẹ',
      tone: 'warning',
      advice:
        'Phát hiện bụi/khí tăng nhẹ. Máy lọc tự động khởi động ở công suất nhẹ để làm sạch tiết kiệm điện.',
    };
  }
  if (aqi <= 150) {
    return {
      label: 'Ô nhiễm trung bình',
      tone: 'warning',
      advice:
        'Chất lượng không khí suy giảm. Máy lọc tự động tăng lên công suất vừa để lọc nhanh.',
    };
  }
  return {
    label: 'Ô nhiễm cao',
    tone: 'danger',
    advice:
      'Cảnh báo ô nhiễm không khí cao! Máy lọc tự động chạy công suất tối đa, nên mở cửa thông thoáng.',
  };
}

export function evaluateDht22Comfort(
  temperature: number,
  humidity: number
): {
  label: string;
  tone: HealthTone;
  advice: string;
} {
  if (temperature > 33 || temperature < 16 || humidity > 82 || humidity < 30) {
    return {
      label: 'Cần điều chỉnh phòng',
      tone: 'warning',
      advice:
        'Nhiệt độ hoặc độ ẩm phòng đang lệch ngưỡng thoải mái cho người cao tuổi.',
    };
  }
  return {
    label: 'Dễ chịu, ổn định',
    tone: 'safe',
    advice: 'Nhiệt độ và độ ẩm phòng đang ở mức phù hợp cho hô hấp và giấc ngủ.',
  };
}

export function computeAutoPurifierState(
  aqi: number,
  temperature: number,
  humidity: number
): AutoPurifierStatus {
  if (aqi > 150) {
    return {
      on: true,
      autoMode: true,
      level: 3,
      levelLabel: 'Mức 3 · Công suất tối đa (Bật tự động)',
      reason: `Chỉ số ô nhiễm đạt ${aqi} AQI (> 150) — tự động chạy công suất tối đa để lọc nhanh khí độc và bụi mịn.`,
      powerSavingNote: 'Đang ưu tiên công suất tối đa xử lý ô nhiễm cao.',
    };
  }
  if (aqi > 100) {
    return {
      on: true,
      autoMode: true,
      level: 2,
      levelLabel: 'Mức 2 · Công suất trung bình (Bật tự động)',
      reason: `Chỉ số ô nhiễm đạt ${aqi} AQI (101–150) — tự động chạy công suất vừa, cân bằng lọc sạch và điện năng.`,
      powerSavingNote: 'Điều chỉnh công suất vừa phù hợp mức ô nhiễm trung bình.',
    };
  }
  if (aqi > 50 || humidity > 78) {
    return {
      on: true,
      autoMode: true,
      level: 1,
      levelLabel: 'Mức 1 · Công suất nhẹ (Bật tự động)',
      reason: `Không khí ở mức ${aqi} AQI, ẩm ${humidity}% — tự động khởi động công suất nhẹ tiết kiệm điện.`,
      powerSavingNote: 'Chạy công suất nhẹ tối ưu điện năng khi ô nhiễm mức thấp.',
    };
  }
  return {
    on: false,
    autoMode: true,
    level: 0,
    levelLabel: 'Đang nghỉ · Chế độ Tiết kiệm điện',
    reason: `Không khí trong lành (${aqi} AQI, ${temperature.toFixed(1)}°C) — máy lọc tự động tạm nghỉ.`,
    powerSavingNote: 'Tự động tắt quạt khi không khí sạch để tiết kiệm điện tối đa.',
  };
}

export function buildSpeechSummary(
  env: EnvironmentReading,
  purifier: AutoPurifierStatus,
  doses: MedicationDose[]
): string {
  const airStatus = evaluateAirQuality(env.aqi);
  const pendingTrays = getAllTraysSorted(doses).filter((d) => !d.taken);

  const envPart = `Chất lượng không khí hiện tại là ${env.aqi} AQI, mức ${airStatus.label}. Nhiệt độ phòng ${env.temperature.toFixed(1)} độ C và độ ẩm ${env.humidity} phần trăm.`;
  const purifierPart = `Máy lọc không khí đang ở trạng thái ${purifier.levelLabel}.`;
  const medPart =
    pendingTrays.length > 0
      ? `Hôm nay còn ${pendingTrays.length} cữ thuốc chưa uống, gần nhất là khay số ${pendingTrays[0].trayNumber} lúc ${pendingTrays[0].time}: ${pendingTrays[0].medicineName}.`
      : 'Hôm nay bác đã uống đầy đủ các cữ thuốc.';

  return `${envPart} ${purifierPart} ${medPart}`;
}

export interface SosQuickSlots {
  contact1: SosContact | null;
  contact2: SosContact | null;
  doctor: SosContact | null;
}

export function resolveSosQuickSlots(contacts: SosContact[]): SosQuickSlots {
  const usedIds = new Set<string>();
  const takeBySlot = (slot: 'contact1' | 'contact2' | 'doctor'): SosContact | null => {
    const found = contacts.find((c) => c.slot === slot);
    if (found) usedIds.add(found.id);
    return found ?? null;
  };

  let contact1 = takeBySlot('contact1');
  let contact2 = takeBySlot('contact2');
  let doctor = takeBySlot('doctor');

  const remaining = contacts.filter((c) => !usedIds.has(c.id));
  for (const c of remaining) {
    if (!doctor && c.relationship.toLowerCase().includes('bác sĩ')) {
      doctor = c;
      usedIds.add(c.id);
    } else if (!contact1) {
      contact1 = c;
      usedIds.add(c.id);
    } else if (!contact2) {
      contact2 = c;
      usedIds.add(c.id);
    } else if (!doctor) {
      doctor = c;
      usedIds.add(c.id);
    }
  }

  return { contact1, contact2, doctor };
}

export function computeSosTargetCount(contacts: SosContact[]): number {
  const validContacts = contacts.filter((c) => c.phone.trim().length > 0);
  return validContacts.length + 1;
}

export function createEmptyMedicalRecord(): MedicalRecordProfile {
  return {
    managingAgency: '',
    facilityName: '',
    department: '',
    patientId: '',
    recordCode: '',
    archiveNumber: '',
    fullNameUpper: '',
    birthDate: '',
    gender: '',
    ethnicity: '',
    cccd: '',
    occupation: '',
    address: '',
    paymentType: '',
    bhytCode: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    admissionTime: '',
    chiefComplaint: '',
    illnessHistory: '',
    allergyHistory: { status: '', details: '' },
    personalHistory: { status: '', details: '' },
    familyHistory: { status: '', details: '' },
    pulse: '',
    temperature: '',
    bloodPressure: '',
    respiratoryRate: '',
    weight: '',
    height: '',
    generalExam: '',
    organExam: '',
    labRows: [
      { stt: 1, group: 'Xét nghiệm (Huyết học, Sinh hóa...)', testName: '', resultSummary: '' },
      { stt: 2, group: 'Chẩn đoán hình ảnh (X-quang, Siêu âm, CT...)', testName: '', resultSummary: '' },
      { stt: 3, group: 'Thăm dò chức năng (Điện tim, Nội soi...)', testName: '', resultSummary: '' },
      { stt: 4, group: 'Dịch vụ khác', testName: '', resultSummary: '' },
    ],
    preliminaryDiagnosis: '',
    preliminaryIcd: '',
    confirmedDiagnosis: '',
    confirmedIcd: '',
    comorbidities: '',
    comorbiditiesIcd: '',
    prescriptions: [
      { stt: 1, drugName: '', unit: '', quantity: '', usage: '' },
      { stt: 2, drugName: '', unit: '', quantity: '', usage: '' },
      { stt: 3, drugName: '', unit: '', quantity: '', usage: '' },
      { stt: 4, drugName: '', unit: '', quantity: '', usage: '' },
    ],
    dischargeTime: '',
    dischargeOutcome: '',
    doctorAdvice: '',
    patientSignature: '',
    doctorSignature: '',
    directorSignature: '',
  };
}

export function buildHealthAlertSmsBody(params: {
  patientName?: string;
  reason: string;
  note?: string;
  timestamp: string;
}): string {
  const who = params.patientName?.trim() || 'Người cao tuổi trong gia đình';
  const notePart = params.note?.trim() ? ` Ghi chú: ${params.note.trim()}.` : '';
  return `[SMART HEALTHCARE] CANH BAO SUC KHOE (${params.timestamp}): ${who} - ${params.reason}.${notePart} Vui long kiem tra va lien he ngay.`;
}

export function buildSmsHref(phones: string[], message: string): string {
  const cleanPhones = phones
    .map((p) => p.replace(/[^\d+]/g, ''))
    .filter((p) => p.length > 0);
  const recipient = cleanPhones.join(',');
  return `sms:${recipient}?body=${encodeURIComponent(message)}`;
}

export function normalizeDocCategoryLabel(
  category: 'emergency' | 'respiratory' | 'medication' | 'daily'
): string {
  switch (category) {
    case 'emergency':
      return 'Cấp cứu & Đột quỵ';
    case 'respiratory':
      return 'Hô hấp & Không khí';
    case 'medication':
      return 'Uống thuốc an toàn';
    case 'daily':
    default:
      return 'Chăm sóc hàng ngày';
  }
}

export function createDefaultGeneralSettings(): import('../types/health').GeneralAppSettings {
  return {
    volume: 85,
    soundAlertsEnabled: true,
    browserNotificationsEnabled: false,
  };
}

export function createDefaultAdminHardwareConfig(): import('../types/health').AdminHardwareConfig {
  return {
    deviceId: 'SMART_HEALTHCARE_01',
    wifiSsid: '',
    wifiGatewayNote: 'Đồng bộ qua Firebase Realtime Database',
    servoAngles: [0, 45, 90, 135],
    mq135BaselineAdc: 650,
    mq135AlertThresholdAdc: 1750,
    dhtTempOffset: 0,
    dhtHumidityOffset: 0,
    firmwareVersion: 'SMART_HEALTHCARE_01 v1.0',
    errorLogs: [],
  };
}

export function createSeedSmartHealthState(now: Date = new Date()): SmartHealthState {
  const nowTime = formatClockTime(now);
  const initialEnv: EnvironmentReading = {
    device_id: 'SMART_HEALTHCARE_01',
    aqi: 0,
    mq135Adc: 0,
    mq135Ppm: 0,
    hasDustSensor: false,
    temperature: 0,
    humidity: 0,
    fanLevel: 0,
    fanMode: 'auto',
    fanRequestedLevel: 0,
    fanDriverReady: false,
    fanActualLevel: null,
    fanSpeed: 0,
    source: 'firebase-rtdb',
    updatedAt: nowTime,
  };

  return {
    environment: initialEnv,
    purifier: computeAutoPurifierState(0, 26, 55),
    doses: [
      {
        id: 'tray-1',
        trayNumber: 1,
        period: 'Sáng',
        time: '07:00',
        medicineName: 'Vitamin B & Bảo Vệ Dạ Dày',
        quantity: '1 viên',
        dosageNote: '1 viên với 150ml nước ấm',
        preMealNote: 'Uống trước ăn sáng 30 phút',
        servoAngle: 0,
        dispenseState: 'WAITING',
        taken: false,
        alarmActive: false,
        device_id: 'SMART_HEALTHCARE_01',
      },
      {
        id: 'tray-2',
        trayNumber: 2,
        period: 'Trưa',
        time: '12:00',
        medicineName: 'Thuốc Hỗ Trợ Tim Mạch',
        quantity: '1 viên',
        dosageNote: '1 viên đúng cữ trưa',
        preMealNote: 'Ăn no trước khi uống thuốc',
        servoAngle: 45,
        dispenseState: 'WAITING',
        taken: false,
        alarmActive: false,
        device_id: 'SMART_HEALTHCARE_01',
      },
      {
        id: 'tray-3',
        trayNumber: 3,
        period: 'Chiều',
        time: '17:30',
        medicineName: 'Thuốc Ổn Định Đường Huyết',
        quantity: '1 viên',
        dosageNote: '1 viên buổi chiều',
        preMealNote: 'Đo đường huyết & ăn nhẹ trước khi uống',
        servoAngle: 90,
        dispenseState: 'WAITING',
        taken: false,
        alarmActive: false,
        device_id: 'SMART_HEALTHCARE_01',
      },
      {
        id: 'tray-4',
        trayNumber: 4,
        period: 'Tối',
        time: '20:30',
        medicineName: 'Thuốc Hoạt Huyết & Ngủ Ngon',
        quantity: '1 viên',
        dosageNote: '1 viên buổi tối',
        preMealNote: 'Tránh uống trà đậm hoặc cà phê trước khi uống',
        servoAngle: 135,
        dispenseState: 'WAITING',
        taken: false,
        alarmActive: false,
        device_id: 'SMART_HEALTHCARE_01',
      },
    ],
    sosContacts: [],
    emergencyCard: {
      fullName: '',
      bloodType: '',
      conditions: '',
      allergies: '',
    },
    medicalRecord: createEmptyMedicalRecord(),
    feelingLogs: [],
    sosEvents: [],
    customDocs: [],
    familyAlerts: [],
    pendingEsp32Commands: [],
    generalSettings: createDefaultGeneralSettings(),
    adminHardwareConfig: createDefaultAdminHardwareConfig(),
    esp32LastSeen: null,
    setupCompleted: true,
  };
}

export function buildLocalDoctorReply(
  question: string,
  env: EnvironmentReading,
  purifier: AutoPurifierStatus,
  options?: {
    dataMode?: DataMode;
    hasLiveData?: boolean;
    isEsp32Online?: boolean;
  }
): string {
  const q = question.toLowerCase();
  const waitingOrOffline =
    options?.hasLiveData === false
      ? '\n[Lưu ý thiết bị: Hệ thống đang chờ dữ liệu đầu tiên từ thiết bị SMART_HEALTHCARE_01 qua Firebase.]'
      : options?.isEsp32Online === false
        ? '\n[Lưu ý kết nối: Thiết bị SMART_HEALTHCARE_01 hiện đang OFFLINE nên chưa có chỉ số cảm biến trực tiếp mới nhất.]'
        : '';

  if (
    q.includes('tăng liều') ||
    q.includes('giảm liều') ||
    q.includes('đổi thuốc') ||
    q.includes('kê đơn') ||
    q.includes('uống thêm viên')
  ) {
    return [
      `Trợ lý sức khỏe chỉ hỗ trợ giải thích thông tin sức khỏe thường thức mang tính tham khảo, KHÔNG chẩn đoán bệnh và KHÔNG được phép kê đơn hay thay đổi liều thuốc của bác.${waitingOrOffline}`,
      '1. Bác hãy tiếp tục tuân thủ đúng số lượng viên và giờ uống đã được bác sĩ điều trị chỉ định trên từng khay.',
      '2. Nếu cảm thấy chưa đỡ hoặc có dấu hiệu bất thường sau khi uống thuốc, hãy liên hệ trực tiếp bác sĩ hoặc cơ sở y tế gần nhất trước khi điều chỉnh bất kỳ viên thuốc nào.',
    ].join('\n');
  }

  if (
    q.includes('huyết áp') ||
    q.includes('chóng mặt') ||
    q.includes('chống mặt') ||
    q.includes('hoa mắt') ||
    q.includes('choáng')
  ) {
    return [
      `Với tình trạng đang hơi mệt, chóng mặt kèm bệnh nền huyết áp cao, bác cần thực hiện các bước an toàn sau (thông tin chỉ mang tính chất tham khảo, không thay thế chẩn đoán bác sĩ):${waitingOrOffline}`,
      '1. Ngồi hoặc nằm nghỉ ngay tại chỗ an toàn, kê đầu hơi cao và thả lỏng, tuyệt đối không đứng dậy đột ngột để tránh té ngã.',
      '2. Nếu có máy đo huyết áp tại nhà, nhờ người thân đo lại ngay sau khi nghỉ 5 phút và thở chậm sâu.',
      '3. Không tự ý uống thêm hoặc tăng gấp đôi liều thuốc huyết áp khi chưa có chỉ định của bác sĩ.',
      '4. Bấm nút Cấp cứu SOS hoặc gọi 115 ngay nếu có dấu hiệu nặng: huyết áp từ 180/120 mmHg trở lên, đau tức ngực, khó thở, tê yếu tay chân hoặc nói khó.',
    ].join('\n');
  }

  if (q.includes('khó thở') || q.includes('đau ngực') || q.includes('tức ngực') || q.includes('tim')) {
    return [
      `Khi thấy tức ngực hoặc khó thở, bác nên xử trí ngay (thông tin tham khảo):${waitingOrOffline}`,
      '1. Dừng mọi hoạt động, ngồi thẳng hoặc tựa lưng góc 45–60 độ nơi thoáng khí, nới lỏng cổ áo.',
      '2. Tập thở chúm môi nhẹ nhàng (hít vào bằng mũi 2 giây, thổi nhẹ ra qua miệng 4 giây).',
      '3. Báo ngay cho người thân bên cạnh. Nếu cơn đau ngực lan lên vai/cổ, vã mồ hôi lạnh hoặc khó thở tăng sau 5 phút, hãy bấm nút SOS / gọi 115 ngay lập tức.',
    ].join('\n');
  }

  if (q.includes('đường huyết') || q.includes('tiểu đường') || q.includes('run tay') || q.includes('vã mồ hôi')) {
    return [
      `Khi có biểu hiện mệt, run tay, vã mồ hôi ở người bệnh tiểu đường (thông tin tham khảo):${waitingOrOffline}`,
      '1. Ngồi yên xuống ngay và đo đường huyết mao mạch nếu có máy.',
      '2. Nếu vẫn tỉnh táo hoàn toàn, có thể uống nửa cốc nước đường ấm hoặc 3–4 viên kẹo đường theo quy tắc 15–15, sau 15 phút kiểm tra lại.',
      '3. Không tự ý uống thêm hoặc đổi liều thuốc tiểu đường lúc đang mệt lả. Nếu có dấu hiệu lơ mơ, gọi ngay người thân và cấp cứu 115.',
    ].join('\n');
  }

  if (q.includes('cảm biến') || q.includes('mq-135') || q.includes('mq135') || q.includes('dht22') || q.includes('adc') || q.includes('quạt')) {
    const adcValue = env.mq135Adc ?? 0;
    const readingLine =
      options?.hasLiveData === false
        ? 'Thiết bị SMART_HEALTHCARE_01 đang chờ gói dữ liệu đầu tiên từ Firebase.'
        : options?.isEsp32Online === false
          ? 'Thiết bị SMART_HEALTHCARE_01 đang OFFLINE nên hệ thống không hiển thị số đo trực tiếp cũ.'
          : `Chỉ số hiện ghi nhận: DHT22 nhiệt độ ${env.temperature.toFixed(1)}°C, độ ẩm ${env.humidity}%, MQ-135 đạt ${adcValue} ADC, quạt đang ở "${purifier.levelLabel}".`;
    return [
      `Giải thích cảm biến môi trường trong thiết bị SMART HEALTHCARE:${waitingOrOffline}`,
      `1. ${readingLine}`,
      '2. DHT22 đo nhiệt độ (°C) và độ ẩm (%) phòng; ngưỡng dễ chịu cho người cao tuổi thường khoảng 24–28°C và độ ẩm 45–65%.',
      '3. MQ-135 đo tín hiệu khí/mùi/khói tổng hợp theo đơn vị ADC (0–4095) — không phải cảm biến đo bụi mịn PM2.5; quạt lọc có 3 mức (Thấp, Trung bình, Cao) và chỉ xác nhận đang chạy khi driver động cơ phản hồi sẵn sàng.',
    ].join('\n');
  }

  if (q.includes('khay') || q.includes('thuốc') || q.includes('hướng dẫn dùng') || q.includes('cách dùng') || q.includes('hồng ngoại')) {
    return [
      `Hướng dẫn sử dụng hộp thuốc thông minh 4 khay (Sáng – Trưa – Chiều – Tối):${waitingOrOffline}`,
      '1. Đến giờ cài đặt, khay Servo tự đẩy ra ("Đã phát"), bật đèn LED và phát loa nhắc uống thuốc.',
      '2. Cảm biến hồng ngoại xác nhận thuốc đã rời khay ở mức phần cứng ("Đã phát"). Để hoàn tất trạng thái "Đã xác nhận uống", người cao tuổi hoặc người chăm sóc cần bấm nút xác nhận đã uống thuốc.',
      '3. Luôn đọc kỹ ghi chú trước khi uống (trước/sau ăn) và không tự ý thay đổi liều lượng khi chưa hỏi bác sĩ.',
    ].join('\n');
  }

  if (q.includes('không khí') || q.includes('ô nhiễm') || q.includes('nhiệt độ') || q.includes('lọc') || q.includes('aqi')) {
    const envSummary =
      options?.hasLiveData === false
        ? 'Thiết bị SMART_HEALTHCARE_01 đang chờ dữ liệu từ phần cứng.'
        : options?.isEsp32Online === false
          ? 'Thiết bị SMART_HEALTHCARE_01 đang OFFLINE, bác vui lòng kiểm tra lại nguồn hoặc Wi-Fi của thiết bị.'
          : `Chỉ số phòng hiện tại: MQ-135 ${env.mq135Adc ?? 0} ADC, nhiệt độ ${env.temperature.toFixed(1)}°C, độ ẩm ${env.humidity}%, quạt "${purifier.levelLabel}".`;
    return [
      `${envSummary}${waitingOrOffline}`,
      '1. Ở chế độ TỰ ĐỘNG, khi tín hiệu MQ-135 tăng cao, quạt lọc sẽ tự điều chỉnh qua 3 mức (Thấp, Trung bình, Cao). Quản trị viên có thể chuyển chế độ Thủ công khi cần.',
      '2. Giữ nhiệt độ phòng khoảng 24–28°C và mở thông thoáng nếu phòng bí khí hoặc có mùi nấu nướng.',
    ].join('\n');
  }

  return [
    `Trợ lý sức khỏe đã ghi nhận câu hỏi "${question}" (thông tin chỉ mang tính chất tham khảo, không thay thế chẩn đoán hay đơn thuốc của bác sĩ):${waitingOrOffline}`,
    '1. Nếu bác đang thấy mệt, hãy ngồi hoặc nằm nghỉ ở nơi thoáng mát, uống từng ngụm nước ấm nhỏ.',
    '2. Kiểm tra lại huyết áp (nếu có máy), xem lịch uống thuốc 4 khay hôm nay và nhờ người thân theo dõi cùng.',
    '3. Nếu có triệu chứng bất thường kéo dài hoặc nặng hơn (đau ngực, khó thở, chóng mặt nhiều), hãy bấm nút Cấp cứu SOS hoặc gọi 115 ngay.',
  ].join('\n');
}


