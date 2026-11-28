import {
  Check,
  Code2,
  Copy,
  Cpu,
  Lock,
  Minus,
  Moon,
  Plus,
  Radio,
  Settings,
  ShieldCheck,
  Sun,
  Type,
  Usb,
} from 'lucide-react';
import { useState } from 'react';
import type { DataMode, SmartHealthState, UserRole } from '../../types/health';
import { canPerformAdminAction, getRoleDisplayLabel } from '../../utils/telemetryModeLogic';

interface WebSettingsSectionProps {
  state: SmartHealthState;
  darkMode: boolean;
  dataMode: DataMode;
  userRole?: UserRole | null;
  onToggleDarkMode: () => void;
  fontSize: number;
  onChangeFontSize: (nextSize: number) => void;
  onSendEsp32Packet: (packet: {
    mq135Aqi: number;
    mq135Adc?: number;
    mq135Ppm: number;
    temperature: number;
    humidity: number;
    fanSpeed?: number;
    source?: 'esp32-http' | 'esp32-serial' | 'firebase-rtdb';
  }) => Promise<void>;
  onIrClearedByTrayNumber: (trayNumber: 1 | 2 | 3 | 4) => Promise<void>;
  onAckCommands: () => Promise<void>;
}

interface SerialPortLike {
  open: (opts: { baudRate: number }) => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}

export function WebSettingsSection({
  state,
  darkMode,
  dataMode,
  userRole,
  onToggleDarkMode,
  fontSize,
  onChangeFontSize,
  onSendEsp32Packet,
  onIrClearedByTrayNumber,
  onAckCommands,
}: WebSettingsSectionProps) {
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showSketch, setShowSketch] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [testingEsp32, setTestingEsp32] = useState(false);
  const [serialStatus, setSerialStatus] = useState<string | null>(null);

  const isAdmin = canPerformAdminAction(userRole);

  const baseUrl =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const firebaseRtdbBase =
    'https://smart-healthcare-32501-default-rtdb.asia-southeast1.firebasedatabase.app';
  const telemetryEndpoint = `${firebaseRtdbBase}/sensors.json`;
  const pillBoxEndpoint = `${firebaseRtdbBase}/pillBox.json`;
  const commandsEndpoint = `${firebaseRtdbBase}/commands/fan.json`;
  const alertsEndpoint = `${firebaseRtdbBase}/alerts.json`;

  const arduinoSketch = `// ESP32 SMART HEALTHCARE: Unified Schema (device_id, timestamp, source) + MQ-135 (ADC) + DHT22 + 3-Level Fan + 4 Servo Trays
#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <ESP32Servo.h>

const char* WIFI_SSID = "TEN_WIFI_NHA_BAN";
const char* WIFI_PASS = "MAT_KHAU_WIFI";
const char* DEVICE_ID = "esp32-smart-health-01";
const char* RTDB_BASE = "${firebaseRtdbBase}";

#define DHTPIN 4
#define DHTTYPE DHT22
#define MQ135_PIN 34
#define PURIFIER_PWM_PIN 25
#define LED_ALERT_PIN 26
#define AUDIO_TRIGGER_PIN 33

const int SERVO_PINS[4] = {13, 12, 14, 27};
const int IR_OBSTACLE_PINS[4] = {16, 17, 18, 19};

DHT dht(DHTPIN, DHTTYPE);
Servo trayServos[4];

void setup() {
  Serial.begin(115200);
  dht.begin();
  pinMode(PURIFIER_PWM_PIN, OUTPUT);
  pinMode(LED_ALERT_PIN, OUTPUT);
  pinMode(AUDIO_TRIGGER_PIN, OUTPUT);
  for (int i = 0; i < 4; i++) {
    trayServos[i].attach(SERVO_PINS[i]);
    trayServos[i].write(0);
    pinMode(IR_OBSTACLE_PINS[i], INPUT);
  }
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(500);
}

void loop() {
  float temp = dht.readTemperature();
  float hum = dht.readHumidity();
  int mq135Adc = analogRead(MQ135_PIN); // 0..4095 (Không gán nhầm làm PM2.5)
  int aqi = constrain(map(mq135Adc, 300, 3200, 15, 220), 10, 400);

  // Mức quạt tự động 0 / 1 / 2 / 3 (hoặc đọc /commands/fan.json nếu Admin bật Manual)
  int fanLevel = 0;
  if (aqi > 150) fanLevel = 3;
  else if (aqi > 100) fanLevel = 2;
  else if (aqi > 50) fanLevel = 1;
  int pwmDuty = fanLevel == 0 ? 0 : fanLevel == 1 ? 90 : fanLevel == 2 ? 170 : 255;
  analogWrite(PURIFIER_PWM_PIN, pwmDuty);

  if (WiFi.status() == WL_CONNECTED && !isnan(temp) && !isnan(hum)) {
    HTTPClient http;
    http.begin(String(RTDB_BASE) + "/sensors.json");
    http.addHeader("Content-Type", "application/json");
    String payload = "{\\"device_id\\":\\"" + String(DEVICE_ID) +
      "\\",\\"source\\":\\"esp32-rtdb\\",\\"online\\":true,\\"hasDustSensor\\":false," +
      "\\"temperature\\":" + String(temp, 1) +
      ",\\"humidity\\":" + String((int)hum) +
      ",\\"mq135Adc\\":" + String(mq135Adc) +
      ",\\"aqi\\":" + String(aqi) +
      ",\\"fanMode\\":\\"auto\\",\\"fanLevel\\":" + String(fanLevel) +
      ",\\"timestamp\\":\\"\\"}"; // Gửi ISO timestamp từ NTP hoặc epoch ms
    http.PUT(payload);
    http.end();
  }
  delay(5000);
}`;

  const handleCopy = async (text: string, which: 'endpoint' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'endpoint') {
        setCopiedEndpoint(true);
        window.setTimeout(() => setCopiedEndpoint(false), 2000);
      } else {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2000);
      }
    } catch {
      setNotice('Không thể tự sao chép, vui lòng bôi đen sao chép thủ công.');
    }
  };

  const handleConnectUsbSerial = async () => {
    const nav = navigator as Navigator & {
      serial?: { requestPort: () => Promise<SerialPortLike> };
    };
    if (!nav.serial) {
      setSerialStatus(
        'Trình duyệt hiện tại chưa hỗ trợ Web Serial USB. Bạn có thể dùng kết nối Wi-Fi HTTPS tới Firebase hoặc /api/esp32/telemetry.'
      );
      return;
    }
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      setSerialStatus('Đã kết nối cổng USB Serial ESP32 (115200 baud). Đang chờ dòng JSON...');
      if (port.readable) {
        const reader = port.readable.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            try {
              const parsed = JSON.parse(line.trim());
              if (parsed.temperature !== undefined || parsed.mq135Adc !== undefined) {
                await onSendEsp32Packet({
                  mq135Aqi: Number(parsed.mq135Aqi ?? parsed.aqi ?? 35),
                  mq135Adc: parsed.mq135Adc !== undefined ? Number(parsed.mq135Adc) : undefined,
                  mq135Ppm: Number(parsed.mq135Ppm ?? 170),
                  temperature: Number(parsed.temperature ?? 26.5),
                  humidity: Number(parsed.humidity ?? 58),
                  source: 'esp32-serial',
                });
              }
            } catch {
              // ignore non-JSON debug lines
            }
          }
        }
      }
    } catch {
      setSerialStatus('Đã hủy chọn cổng USB Serial hoặc thiết bị chưa cắm vào máy.');
    }
  };

  const handleSimTest = async (
    aqi: number,
    adc: number,
    ppm: number,
    fanSpeed: number,
    label: string
  ) => {
    if (dataMode !== 'SIMULATION') return;
    setTestingEsp32(true);
    try {
      await onSendEsp32Packet({
        mq135Aqi: aqi,
        mq135Adc: adc,
        mq135Ppm: ppm,
        temperature: 27.2,
        humidity: 60,
        fanSpeed,
        source: 'firebase-rtdb',
      });
      setNotice(label);
    } finally {
      setTestingEsp32(false);
    }
  };

  const cardSurface = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200 text-[#0F172A]';
  const subSurface = darkMode
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A]';

  return (
    <section
      id="cai-dat"
      aria-label="Cài đặt hệ thống & Phần cứng ESP32"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6"
    >
      <div>
        <p className="text-[0.9rem] font-bold text-[#0D9488] flex items-center gap-1.5">
          <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Tùy chỉnh hiển thị, Phân quyền RBAC &amp; Schema kết nối ESP32</span>
        </p>
        <h2 className="text-[1.85rem] font-extrabold tracking-tight">
          Cài đặt hệ thống
        </h2>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-2xl bg-[#F0FDF4] border border-[#16A34A]/35 px-5 py-3.5 text-[0.95rem] font-bold text-[#15803D]"
        >
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Accessibility, RBAC Info & Isolated Simulation Panel */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          <div className={`rounded-[22px] p-6 border shadow-sm flex flex-col gap-4 ${cardSurface}`}>
            <div className="flex items-center gap-2 font-extrabold text-[1.08rem]">
              <Type className="w-5 h-5 text-[#0D9488] shrink-0" aria-hidden="true" />
              <span>Cỡ chữ hiển thị toàn trang ({fontSize}px)</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => onChangeFontSize(Math.max(15, fontSize - 2))}
                className={`min-h-[44px] rounded-xl border font-bold text-[0.9rem] flex items-center justify-center gap-1 ${subSurface}`}
              >
                <Minus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Nhỏ hơn</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeFontSize(16)}
                className="min-h-[44px] rounded-xl bg-[#F0FDFA] hover:bg-[#CCFBF1] text-[#0F766E] font-bold text-[0.9rem]"
              >
                Chuẩn web
              </button>
              <button
                type="button"
                onClick={() => onChangeFontSize(Math.min(22, fontSize + 2))}
                className="min-h-[44px] rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-[0.9rem] flex items-center justify-center gap-1"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Lớn hơn</span>
              </button>
            </div>

            <div className="pt-3 border-t border-slate-200/70 flex items-center justify-between gap-3">
              <div>
                <p className="font-bold text-[1rem]">Chế độ màu giao diện</p>
                <p className="text-[0.86rem] opacity-75">
                  Chuyển đổi Sáng / Tối độ tương phản cao cho người cao tuổi
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleDarkMode}
                className={`min-h-[44px] px-4 rounded-xl border font-bold text-[0.9rem] flex items-center gap-2 whitespace-nowrap ${subSurface}`}
              >
                {darkMode ? (
                  <>
                    <Sun className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                    <span>Giao diện Sáng</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4 text-[#0056B3] shrink-0" aria-hidden="true" />
                    <span>Giao diện Tối</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* RBAC & Security Posture Card */}
          <div className={`rounded-[22px] p-6 border shadow-sm flex flex-col gap-3 ${cardSurface}`}>
            <div className="flex items-center gap-2 font-extrabold text-[1.06rem] text-[#0D9488]">
              <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Phân quyền &amp; Bảo mật Firebase</span>
            </div>
            <p className="text-[0.9rem]">
              Vai trò hiện tại: <strong>{getRoleDisplayLabel(userRole)}</strong>
            </p>
            <ul className="text-[0.85rem] space-y-1.5 opacity-90 list-disc pl-5">
              <li>
                <strong>Admin:</strong> Thêm/sửa/xóa lịch thuốc, đẩy khay, chuyển chế độ quạt Tự động/Thủ công (Mức 1–3).
              </li>
              <li>
                <strong>Người chăm sóc (Caregiver):</strong> Theo dõi dashboard, xác nhận đã uống thuốc, xử lý cảnh báo, xuất báo cáo CSV.
              </li>
              <li>
                <strong>Bảo mật:</strong> Frontend tuyệt đối không chứa Firebase Admin SDK key; sử dụng Firebase Security Rules theo từng nhánh.
              </li>
            </ul>
          </div>

          {/* Hardware Simulation Panel (Strictly Isolated) */}
          <div className={`rounded-[22px] p-6 border shadow-sm flex flex-col gap-3.5 ${cardSurface}`}>
            <div className="flex items-center gap-2 font-extrabold text-[1.06rem] text-[#0D9488]">
              <Radio className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Kiểm thử mô phỏng (Chỉ chạy ở chế độ SIMULATION)</span>
            </div>

            {dataMode === 'REAL' ? (
              <div className="rounded-xl border border-amber-300 bg-[#FFFBEB] dark:bg-amber-950/40 px-3.5 py-3 text-[0.86rem] font-semibold text-[#92400E] dark:text-amber-200 flex items-start gap-2">
                <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Đang ở chế độ <strong>REAL</strong> — hệ thống khóa tính năng ghi gói mô phỏng để không bao giờ trộn hoặc ghi đè dữ liệu phần cứng ESP32 thật.
                </span>
              </div>
            ) : (
              <>
                <p className="text-[0.88rem] opacity-80">
                  Mô phỏng gói tin MQ-135 &amp; cảm biến hồng ngoại ngay trong vùng SIMULATION tách biệt:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={testingEsp32}
                    onClick={() =>
                      void handleSimTest(
                        28,
                        640,
                        160,
                        0,
                        'Đã cập nhật gói mô phỏng Khí sạch (640 ADC · Quạt tắt).'
                      )
                    }
                    className="min-h-[44px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-[0.86rem] px-3"
                  >
                    Mô phỏng: Khí sạch (640 ADC)
                  </button>
                  <button
                    type="button"
                    disabled={testingEsp32}
                    onClick={() =>
                      void handleSimTest(
                        175,
                        2850,
                        480,
                        100,
                        'Đã cập nhật gói mô phỏng Ô nhiễm cao (2850 ADC · Quạt Mức 3).'
                      )
                    }
                    className="min-h-[44px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-[0.86rem] px-3"
                  >
                    Mô phỏng: Ô nhiễm cao (2850 ADC)
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/70">
                  {([1, 2, 3, 4] as const).map((trayNum) => (
                    <button
                      key={trayNum}
                      type="button"
                      onClick={() => void onIrClearedByTrayNumber(trayNum)}
                      className={`min-h-[40px] rounded-xl border text-[0.82rem] font-bold px-2 ${subSurface}`}
                    >
                      IR Khay {trayNum}
                    </button>
                  ))}
                </div>
              </>
            )}

            {isAdmin && state.pendingEsp32Commands.length > 0 && (
              <button
                type="button"
                onClick={() => void onAckCommands()}
                className="min-h-[42px] rounded-xl bg-slate-200 hover:bg-slate-300 text-[#0F172A] font-bold text-[0.86rem]"
              >
                Xóa hàng đợi lệnh phần cứng ({state.pendingEsp32Commands.length})
              </button>
            )}
          </div>
        </div>

        {/* Right: ESP32 Endpoints + Unified Schema Arduino C++ Code */}
        <div className={`lg:col-span-7 rounded-[22px] p-6 border shadow-sm flex flex-col gap-4 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#0D9488] font-extrabold text-[1.08rem]">
              <Cpu className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Cấu trúc Firebase RTDB &amp; Code ESP32 Chuẩn Thống Nhất</span>
            </div>
            <button
              type="button"
              onClick={() => void handleConnectUsbSerial()}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#0F2D4A] hover:bg-[#134E4A] text-white font-bold text-[0.85rem] flex items-center gap-1.5"
            >
              <Usb className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Kết nối USB Serial</span>
            </button>
          </div>

          {serialStatus && (
            <p className="rounded-xl bg-[#FFFBEB] text-[#B45309] px-3.5 py-2.5 text-[0.88rem] font-semibold">
              {serialStatus}
            </p>
          )}

          <div className="rounded-xl bg-slate-950 text-teal-300 p-4 text-[0.8rem] font-mono space-y-1.5 break-all">
            <div>SENSORS  (/sensors):      {telemetryEndpoint}</div>
            <div className="text-sky-300">PILLBOX  (/pillBox):      {pillBoxEndpoint}</div>
            <div className="text-emerald-300">COMMANDS (/commands/fan): {commandsEndpoint}</div>
            <div className="text-amber-300">ALERTS   (/alerts):       {alertsEndpoint}</div>
            <div className="text-slate-400 text-[0.74rem] pt-1">
              Fallback API URL: {baseUrl}/api/esp32/telemetry · Bắt buộc có device_id, timestamp, source
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopy(telemetryEndpoint, 'endpoint')}
              className={`min-h-[44px] rounded-xl border font-bold text-[0.9rem] flex items-center justify-center gap-2 ${subSurface}`}
            >
              {copiedEndpoint ? (
                <>
                  <Check className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
                  <span>Đã sao chép Endpoint</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>Chép URL Firebase /sensors</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowSketch((prev) => !prev)}
              className="min-h-[44px] rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-[0.9rem] flex items-center justify-center gap-2"
            >
              <Code2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{showSketch ? 'Thu gọn code ESP32 (.ino)' : 'Mở code mẫu ESP32 (.ino)'}</span>
            </button>
          </div>

          {showSketch && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[0.86rem] font-bold text-[#0D9488]">
                  Code Arduino C++ (device_id, timestamp, source, mq135Adc, DHT22, quạt 3 mức):
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy(arduinoSketch, 'code')}
                  className="px-3.5 py-2 rounded-lg bg-[#0F2D4A] text-white text-[0.8rem] font-bold whitespace-nowrap shrink-0"
                >
                  {copiedCode ? 'Đã chép code' : 'Chép toàn bộ code'}
                </button>
              </div>
              <pre className="rounded-xl bg-slate-950 text-slate-100 p-4 text-[0.76rem] font-mono overflow-x-auto max-h-[300px]">
                {arduinoSketch}
              </pre>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
