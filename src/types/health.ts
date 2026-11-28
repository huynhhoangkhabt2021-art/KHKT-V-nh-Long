export type DayPeriod = 'Sáng' | 'Trưa' | 'Chiều' | 'Tối';

export type FeelingMood = 'Khỏe' | 'Tạm ổn' | 'Hơi mệt';

export type HealthTone = 'safe' | 'warning' | 'danger';

export type DataMode = 'REAL';

export type DeviceConnectionStatus = 'WAITING' | 'ONLINE' | 'OFFLINE';

export type FanMode = 'auto' | 'manual';

export type UserRole =
  | 'admin'
  | 'caregiver'
  | 'elderly'
  | 'relative'
  | 'doctor';

export type PurifierLevel = 0 | 1 | 2 | 3;

export type MedicationDispenseState =
  | 'WAITING'
  | 'MEDICINE_DUE'
  | 'DISPENSING'
  | 'DISPENSED'
  | 'DISPENSE_FAILED'
  | 'USER_CONFIRMED'
  | 'MISSED';

export type AlertCategory =
  | 'med_due'
  | 'med_failed'
  | 'env_abnormal'
  | 'esp32_offline'
  | 'sensor_error'
  | 'manual_sos';

export type AlertStatus = 'new' | 'acknowledged' | 'resolved';

export type ActivityEventType =
  | 'environment'
  | 'dispense'
  | 'fan'
  | 'alert';

export type AppView =
  | 'overview'
  | 'medications'
  | 'air'
  | 'alerts'
  | 'caregiver'
  | 'sos';

export type CaregiverSubTab =
  | 'health-record'
  | 'assistant'
  | 'docs'
  | 'general-settings'
  | 'advanced-settings';

export interface AuthUser {
  id: string;
  fullName: string;
  username: string;
  phone: string;
  role: UserRole;
  createdAt: string;
}

export interface ExtraSensorReading {
  id: string;
  label: string;
  value: number | string;
  unit: string;
  status?: HealthTone;
}

export interface IrTraySensors {
  tray1_detected: boolean;
  tray2_detected: boolean;
  tray3_detected: boolean;
  tray4_detected: boolean;
  updatedAt?: string;
}

export interface FanTelemetryState {
  mode: FanMode;
  requestedLevel: PurifierLevel;
  driverReady: boolean;
  actualLevel: PurifierLevel | null;
}

export interface GeneralAppSettings {
  volume: number; // 0..100
  soundAlertsEnabled: boolean;
  browserNotificationsEnabled: boolean;
}

export interface HardwareErrorLogEntry {
  id: string;
  timestamp: string;
  code: string;
  message: string;
}

export interface AdminHardwareConfig {
  deviceId: string;
  wifiSsid: string;
  wifiGatewayNote?: string;
  servoAngles: [number, number, number, number];
  mq135BaselineAdc: number;
  mq135AlertThresholdAdc: number;
  dhtTempOffset: number;
  dhtHumidityOffset: number;
  firmwareVersion: string;
  lastSensorCheckAt?: string;
  lastSensorCheckResult?: string;
  lastMotorTestLevel?: PurifierLevel;
  lastMotorTestAt?: string;
  errorLogs: HardwareErrorLogEntry[];
}

export interface MedicationDose {
  id: string;
  trayNumber: 1 | 2 | 3 | 4;
  period: DayPeriod;
  time: string; // HH:MM
  medicineName: string;
  quantity?: string; // Số lượng (VD: "1 viên", "2 viên")
  dosageNote: string;
  preMealNote: string; // Hướng dẫn / Lưu ý trước khi uống thuốc
  servoAngle: number;
  dispenseState?: MedicationDispenseState;
  taken: boolean;
  takenAt?: string; // HH:MM (lúc người dùng/người chăm sóc xác nhận đã uống)
  dispensedAt?: string; // HH:MM (lúc khay vừa đẩy ra / phát hiện IR qua khay)
  failureReason?: string;
  alarmActive?: boolean; // Đang bật đèn LED & âm thanh nhắc uống chờ cảm biến hồng ngoại
  irClearedAt?: string; // Thời điểm cảm biến hồng ngoại phát hiện thuốc đã lấy khỏi khay
  device_id?: string;
  timestamp?: string;
  source?: string;
}

export interface EnvironmentReading {
  device_id?: string;
  timestamp?: string; // ISO or epoch string
  receivedAtMs?: number; // Epoch ms when packet was created/received
  aqi: number;
  mq135Adc?: number; // Raw ADC 0..4095 from MQ-135
  mq135Ppm: number;
  hasDustSensor?: boolean; // True ONLY when a dedicated dust sensor (e.g. PMS5003/GP2Y10) is attached
  pm25?: number;
  temperature: number; // DHT22 °C
  humidity: number; // DHT22 %
  fanLevel?: PurifierLevel;
  fanMode?: FanMode;
  fanRequestedLevel?: PurifierLevel;
  fanDriverReady?: boolean;
  fanActualLevel?: PurifierLevel | null;
  fanSpeed?: number | string;
  ir?: IrTraySensors;
  sensorError?: string | null;
  extraSensors?: ExtraSensorReading[];
  source:
    | 'seed'
    | 'esp32-http'
    | 'esp32-serial'
    | 'firebase-rtdb'
    | 'esp32-rtdb';
  updatedAt: string;
}

export interface EnvironmentHistoryPoint {
  id: string;
  timestamp: string;
  timeLabel: string;
  temperature: number;
  humidity: number;
  mq135Adc: number;
  aqi: number;
  fanLevel: PurifierLevel;
  mode: DataMode;
  device_id: string;
  source: string;
}

export interface DispenseHistoryEntry {
  id: string;
  trayNumber: 1 | 2 | 3 | 4;
  period: DayPeriod;
  medicineName: string;
  quantity: string;
  state: MedicationDispenseState;
  detail: string;
  timestamp: string;
  dateKey: string; // YYYY-MM-DD
  mode: DataMode;
  device_id: string;
  source: string;
}

export interface AlertCenterItem {
  id: string;
  category: AlertCategory;
  categoryLabel: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  status: AlertStatus;
  timestamp: string;
  dateKey: string; // YYYY-MM-DD
  mode: DataMode;
  device_id: string;
  source: string;
  resolvedAt?: string;
}

export interface ActivityHistoryEntry {
  id: string;
  type: ActivityEventType;
  typeLabel: string;
  summary: string;
  details: string;
  severity?: 'info' | 'warning' | 'critical';
  timestamp: string;
  dateKey: string; // YYYY-MM-DD
  mode: DataMode;
  device_id: string;
  source: string;
}

export interface SyncStatusState {
  status: 'idle' | 'syncing' | 'synced' | 'error';
  message: string;
  updatedAt: string;
}

export interface HardwareAlertState {
  isAlert: boolean;
  message: string;
  category?: AlertCategory;
  severity?: 'info' | 'warning' | 'critical';
  status?: AlertStatus;
  device_id?: string;
  timestamp?: string;
  source?: string;
}

export interface AutoPurifierStatus {
  on: boolean;
  autoMode: boolean;
  fanMode?: FanMode;
  level: PurifierLevel;
  requestedLevel?: PurifierLevel;
  driverReady?: boolean;
  actualLevel?: PurifierLevel | null;
  levelLabel: string;
  reason: string;
  powerSavingNote: string;
}

export interface SosContact {
  id: string;
  slot?: 'contact1' | 'contact2' | 'doctor';
  name: string;
  relationship: string;
  phone: string;
  priority: number;
}

export interface EmergencyMedicalCard {
  fullName: string;
  bloodType: string;
  conditions: string;
  allergies: string;
}

export interface MedicalRecordAllergyRow {
  status: '' | 'Khong' | 'Co';
  details: string;
}

export interface MedicalRecordLabRow {
  stt: number;
  group: string;
  testName: string;
  resultSummary: string;
}

export interface MedicalRecordPrescriptionRow {
  stt: number;
  drugName: string;
  unit: string;
  quantity: string;
  usage: string;
}

export interface MedicalRecordProfile {
  managingAgency: string;
  facilityName: string;
  department: string;
  patientId: string;
  recordCode: string;
  archiveNumber: string;

  fullNameUpper: string;
  birthDate: string;
  gender: '' | 'Nam' | 'Nữ' | 'Khác';
  ethnicity: string;
  cccd: string;
  occupation: string;
  address: string;
  paymentType: '' | 'BHYT' | 'Thu phí' | 'Khác';
  bhytCode: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  admissionTime: string;

  chiefComplaint: string;
  illnessHistory: string;
  allergyHistory: MedicalRecordAllergyRow;
  personalHistory: MedicalRecordAllergyRow;
  familyHistory: MedicalRecordAllergyRow;

  pulse: string;
  temperature: string;
  bloodPressure: string;
  respiratoryRate: string;
  weight: string;
  height: string;
  generalExam: string;
  organExam: string;

  labRows: MedicalRecordLabRow[];

  preliminaryDiagnosis: string;
  preliminaryIcd: string;
  confirmedDiagnosis: string;
  confirmedIcd: string;
  comorbidities: string;
  comorbiditiesIcd: string;
  prescriptions: MedicalRecordPrescriptionRow[];

  dischargeTime: string;
  dischargeOutcome:
    | ''
    | 'Khỏi'
    | 'Đỡ, giảm'
    | 'Không thay đổi'
    | 'Nặng hơn'
    | 'Chuyển tuyến';
  doctorAdvice: string;

  patientSignature: string;
  doctorSignature: string;
  directorSignature: string;
}

export interface FeelingLog {
  id: string;
  mood: FeelingMood | 'Ghi chú';
  note?: string;
  timestamp: string;
}

export interface SosEvent {
  id: string;
  status: 'countdown' | 'dispatched' | 'cancelled';
  timestamp: string;
  contactName?: string;
  sentCount?: number;
  totalTargets?: number;
}

export interface Esp32PendingCommand {
  id: string;
  type: 'OPEN_TRAY' | 'STOP_ALARM' | 'SET_FAN';
  trayNumber?: 1 | 2 | 3 | 4;
  servoAngle?: number;
  medicineName?: string;
  ledOn?: boolean;
  audioAlert?: boolean;
  fanMode?: FanMode;
  fanLevel?: PurifierLevel;
  createdAt: string;
}

export interface CustomMedicalDoc {
  id: string;
  category: 'emergency' | 'respiratory' | 'medication' | 'daily';
  categoryLabel: string;
  title: string;
  summaryPoints: string[];
  warningSigns: string[];
  firstAidSteps: string[];
  avoidActions: string[];
  citationTitle: string;
  citationOrg: string;
  citationRef: string;
  citationUrl: string;
  createdAt: string;
}

export interface FamilyHealthAlert {
  id: string;
  severity: 'warning' | 'critical';
  title: string;
  message: string;
  smsBody: string;
  targets: Array<{ name: string; phone: string }>;
  channels: Array<'web' | 'sms'>;
  smsWebhookSent: boolean;
  acknowledged: boolean;
  timestamp: string;
}

export interface SmartHealthState {
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  doses: MedicationDose[];
  sosContacts: SosContact[];
  emergencyCard: EmergencyMedicalCard;
  medicalRecord: MedicalRecordProfile;
  feelingLogs: FeelingLog[];
  sosEvents: SosEvent[];
  customDocs: CustomMedicalDoc[];
  familyAlerts: FamilyHealthAlert[];
  pendingEsp32Commands: Esp32PendingCommand[];
  generalSettings?: GeneralAppSettings;
  adminHardwareConfig?: AdminHardwareConfig;
  esp32LastSeen: string | null;
  setupCompleted: boolean;
}
