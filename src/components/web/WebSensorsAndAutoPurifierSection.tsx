import {
  Activity,
  AlertTriangle,
  Cpu,
  Droplets,
  Fan,
  Info,
  Leaf,
  Lock,
  Thermometer,
  Wifi,
  WifiOff,
  Wind,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import type {
  DataMode,
  EnvironmentHistoryPoint,
  FanMode,
  PurifierLevel,
  SmartHealthState,
  UserRole,
} from '../../types/health';
import { formatFanSpeedDisplay } from '../../utils/firebaseRtdbMapper';
import { evaluateDht22Comfort } from '../../utils/healthLogic';
import {
  canPerformAdminAction,
  evaluateMq135AirQuality,
} from '../../utils/telemetryModeLogic';

interface WebSensorsAndAutoPurifierSectionProps {
  state: SmartHealthState;
  darkMode: boolean;
  dataMode: DataMode;
  isEsp32Online: boolean;
  esp32StatusLabel: 'ONLINE' | 'OFFLINE';
  esp32LastUpdatedDisplay: string;
  esp32Reason: string;
  sensorHistory: EnvironmentHistoryPoint[];
  fanMode: FanMode;
  userRole?: UserRole | null;
  rtdbError?: string | null;
  onChangeFanControl: (nextMode: FanMode, nextLevel?: PurifierLevel) => Promise<void>;
  onSimulateAir?: (packet: {
    aqi: number;
    mq135Adc: number;
    mq135Ppm: number;
    temperature: number;
    humidity: number;
    fanLevel: PurifierLevel;
    sensorError?: string | null;
  }) => Promise<void>;
  onOpenAuth?: () => void;
}

type ChartSeriesFilter = 'all' | 'temp' | 'hum' | 'adc';

export function WebSensorsAndAutoPurifierSection({
  state,
  darkMode,
  dataMode,
  isEsp32Online,
  esp32StatusLabel,
  esp32LastUpdatedDisplay,
  esp32Reason,
  sensorHistory,
  fanMode,
  userRole,
  rtdbError = null,
  onChangeFanControl,
  onSimulateAir,
  onOpenAuth,
}: WebSensorsAndAutoPurifierSectionProps) {
  const [busyFan, setBusyFan] = useState(false);
  const [testingSim, setTestingSim] = useState(false);
  const [chartFilter, setChartFilter] = useState<ChartSeriesFilter>('all');

  const { environment, purifier } = state;
  const showLiveMetrics = dataMode === 'SIMULATION' || isEsp32Online;
  const isAdmin = canPerformAdminAction(userRole);
  const mq135Adc = environment.mq135Adc ?? 0;
  const fanSpeedText = formatFanSpeedDisplay(environment.fanSpeed);

  const airEval = showLiveMetrics
    ? evaluateMq135AirQuality(mq135Adc, environment.aqi)
    : {
        label: 'ESP32 OFFLINE',
        tone: 'danger' as const,
        advice:
          'Không hiển thị chỉ số cũ như dữ liệu trực tiếp. Vui lòng kiểm tra kết nối ESP32.',
        recommendedLevel: 0 as PurifierLevel,
      };

  const dhtStatus = showLiveMetrics
    ? evaluateDht22Comfort(environment.temperature, environment.humidity)
    : {
        label: 'ESP32 OFFLINE',
        tone: 'warning' as const,
        advice: 'Chưa nhận gói DHT22 mới từ mạch ESP32.',
      };

  const handleFanAction = async (nextMode: FanMode, nextLevel?: PurifierLevel) => {
    if (!isAdmin || busyFan) return;
    setBusyFan(true);
    try {
      await onChangeFanControl(nextMode, nextLevel);
    } finally {
      setBusyFan(false);
    }
  };

  const handleSimPreset = async (packet: {
    aqi: number;
    mq135Adc: number;
    mq135Ppm: number;
    temperature: number;
    humidity: number;
    fanLevel: PurifierLevel;
    sensorError?: string | null;
  }) => {
    if (!onSimulateAir || testingSim || dataMode !== 'SIMULATION') return;
    setTestingSim(true);
    try {
      await onSimulateAir(packet);
    } finally {
      setTestingSim(false);
    }
  };

  const cardClass = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200/90 text-[#0F172A]';

  // SVG Time-Series Chart Geometry
  const chartPoints = sensorHistory.slice(-16);
  const svgW = 720;
  const svgH = 220;
  const padL = 42;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const buildPolyline = (values: number[], minVal: number, maxVal: number) => {
    if (values.length === 0) return '';
    const span = Math.max(1, maxVal - minVal);
    return values
      .map((val, idx) => {
        const x =
          values.length === 1
            ? padL + plotW / 2
            : padL + (idx / (values.length - 1)) * plotW;
        const norm = Math.max(0, Math.min(1, (val - minVal) / span));
        const y = padT + plotH - norm * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const tempLine = buildPolyline(
    chartPoints.map((p) => p.temperature),
    15,
    45
  );
  const humLine = buildPolyline(
    chartPoints.map((p) => p.humidity),
    20,
    100
  );
  const adcLine = buildPolyline(
    chartPoints.map((p) => p.mq135Adc),
    0,
    4095
  );

  return (
    <section
      id="cam-bien"
      aria-label="Giám sát môi trường DHT22 & MQ-135"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6"
    >
      {/* Section Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.88rem] font-bold text-[#0D9488] flex items-center gap-1.5">
            {esp32StatusLabel === 'ONLINE' ? (
              <Wifi className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
            ) : (
              <WifiOff className="w-4 h-4 text-[#DC2626] shrink-0" aria-hidden="true" />
            )}
            <span>
              Chế độ {dataMode} · Thiết bị {environment.device_id || 'esp32-smart-health-01'} ·{' '}
              {dataMode === 'SIMULATION'
                ? 'Dữ liệu mô phỏng trình diễn'
                : `ESP32 ${esp32StatusLabel} (Cập nhật cuối: ${esp32LastUpdatedDisplay})`}
            </span>
          </p>
          <h2 className="text-[1.85rem] font-extrabold tracking-tight">
            Giám Sát Môi Trường (DHT22 &amp; MQ-135)
          </h2>
        </div>

        {/* Isolated SIMULATION Presets ONLY shown in SIMULATION mode */}
        {dataMode === 'SIMULATION' && onSimulateAir && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testingSim}
              onClick={() =>
                void handleSimPreset({
                  aqi: 28,
                  mq135Adc: 620,
                  mq135Ppm: 155,
                  temperature: 26.4,
                  humidity: 56,
                  fanLevel: 0,
                  sensorError: null,
                })
              }
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F0FDFA] border border-teal-200 text-[#0F766E] text-[0.82rem] font-bold hover:bg-teal-100"
            >
              Mô phỏng: Khí tốt (620 ADC)
            </button>
            <button
              type="button"
              disabled={testingSim}
              onClick={() =>
                void handleSimPreset({
                  aqi: 92,
                  mq135Adc: 1580,
                  mq135Ppm: 303,
                  temperature: 28.2,
                  humidity: 66,
                  fanLevel: 1,
                  sensorError: null,
                })
              }
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FFFBEB] border border-amber-200 text-[#B45309] text-[0.82rem] font-bold hover:bg-amber-100"
            >
              Mô phỏng: Ô nhiễm nhẹ (1580 ADC)
            </button>
            <button
              type="button"
              disabled={testingSim}
              onClick={() =>
                void handleSimPreset({
                  aqi: 185,
                  mq135Adc: 2950,
                  mq135Ppm: 498,
                  temperature: 31.0,
                  humidity: 74,
                  fanLevel: 3,
                  sensorError: null,
                })
              }
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FEF2F2] border border-red-200 text-[#DC2626] text-[0.82rem] font-bold hover:bg-red-100"
            >
              Mô phỏng: Ô nhiễm cao (2950 ADC)
            </button>
            <button
              type="button"
              disabled={testingSim}
              onClick={() =>
                void handleSimPreset({
                  aqi: 140,
                  mq135Adc: 2250,
                  mq135Ppm: 404,
                  temperature: 27.5,
                  humidity: 62,
                  fanLevel: 2,
                  sensorError: 'Mất tín hiệu đọc DHT22 trong gói mô phỏng',
                })
              }
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-300 text-[#334155] text-[0.82rem] font-bold hover:bg-slate-200"
            >
              Mô phỏng: Lỗi cảm biến
            </button>
          </div>
        )}
      </div>

      {/* Offline Banner in REAL mode */}
      {dataMode === 'REAL' && !isEsp32Online && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEF2F2] dark:bg-red-950/50 border-2 border-[#DC2626] px-5 py-4 text-[#991B1B] dark:text-red-200 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <WifiOff className="w-6 h-6 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
            <div>
              <p className="font-extrabold text-[1rem]">
                ESP32 OFFLINE — Dữ liệu cũ đã bị ẩn khỏi chế độ trực tiếp
              </p>
              <p className="text-[0.9rem] mt-0.5">
                Thời gian cập nhật cuối cùng: <strong className="tabular-nums">{esp32LastUpdatedDisplay}</strong> · {esp32Reason}
              </p>
            </div>
          </div>
        </div>
      )}

      {rtdbError && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEF2F2] border border-red-300 px-4 py-3 text-[0.92rem] font-bold text-[#991B1B]"
        >
          {rtdbError}
        </div>
      )}

      {environment.sensorError && showLiveMetrics && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FFFBEB] border border-amber-300 px-4 py-3 text-[0.92rem] font-bold text-[#92400E] flex items-center gap-2"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 text-[#D97706]" aria-hidden="true" />
          <span>Cảnh báo cảm biến: {environment.sensorError}</span>
        </div>
      )}

      {/* 3 Main Cards: MQ-135 (ADC), DHT22 (Temp/Hum), 3-Level Fan Control */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card 1: MQ-135 Gas & Air Quality (NO false PM2.5) */}
        <article
          className={`rounded-[22px] p-6 border shadow-sm flex flex-col justify-between gap-4 ${cardClass}`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 font-bold text-[1.05rem]">
                <span className="w-10 h-10 rounded-xl bg-[#F0FDFA] text-[#0D9488] flex items-center justify-center shrink-0">
                  <Wind className="w-5 h-5" aria-hidden="true" />
                </span>
                <span>Cảm biến khí MQ-135</span>
              </div>
              <span
                className={`text-[0.86rem] font-extrabold ${
                  !showLiveMetrics
                    ? 'text-slate-500'
                    : airEval.tone === 'safe'
                      ? 'text-[#0D9488]'
                      : airEval.tone === 'warning'
                        ? 'text-[#D97706]'
                        : 'text-[#DC2626]'
                }`}
              >
                {airEval.label}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div
                className={`rounded-xl p-3.5 border ${
                  darkMode ? 'bg-slate-800 border-slate-700' : 'bg-[#F8FAFC] border-slate-200'
                }`}
              >
                <p className="text-[0.82rem] font-semibold opacity-75">
                  Tín hiệu MQ-135 (ADC)
                </p>
                <p className="text-[1.75rem] font-extrabold leading-tight tabular-nums mt-0.5">
                  {showLiveMetrics ? mq135Adc : '--'}{' '}
                  <span className="text-[0.82rem] font-semibold opacity-75">ADC</span>
                </p>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  darkMode ? 'bg-slate-800 border-slate-700' : 'bg-[#F8FAFC] border-slate-200'
                }`}
              >
                <p className="text-[0.82rem] font-semibold opacity-75">
                  Mức khí / AQI quy đổi
                </p>
                <p className="text-[1.75rem] font-extrabold leading-tight tabular-nums mt-0.5">
                  {showLiveMetrics ? environment.aqi : '--'}{' '}
                  <span className="text-[0.82rem] font-semibold opacity-75">AQI</span>
                </p>
              </div>
            </div>

            {/* Dedicated Dust Sensor PM2.5 shown ONLY when hasDustSensor === true */}
            {showLiveMetrics && environment.hasDustSensor ? (
              <div className="mt-3 rounded-xl p-3 border border-teal-200 bg-[#F0FDFA] text-[#0F766E] flex items-center justify-between">
                <span className="text-[0.84rem] font-bold">Bụi mịn PM2.5 (Cảm biến bụi rời):</span>
                <span className="text-[1.1rem] font-extrabold tabular-nums">
                  {(environment.pm25 ?? 0).toFixed(1)} µg/m³
                </span>
              </div>
            ) : (
              <div
                className={`mt-3 rounded-xl p-3 border text-[0.82rem] flex items-start gap-2 ${
                  darkMode
                    ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                    : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                }`}
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#0D9488]" aria-hidden="true" />
                <span>
                  MQ-135 chỉ đo nồng độ khí/mùi/khói (ADC), không đo bụi mịn PM2.5. Chỉ số PM2.5 chỉ hiển thị khi gắn thêm cảm biến bụi chuyên dụng.
                </span>
              </div>
            )}
          </div>

          <p className={`text-[0.88rem] leading-snug ${darkMode ? 'text-slate-300' : 'text-[#475569]'}`}>
            {airEval.advice}
          </p>
        </article>

        {/* Card 2: DHT22 Temperature & Humidity */}
        <article
          className={`rounded-[22px] p-6 border shadow-sm flex flex-col justify-between gap-4 ${cardClass}`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 font-bold text-[1.05rem]">
                <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] text-[#EA580C] flex items-center justify-center shrink-0">
                  <Thermometer className="w-5 h-5" aria-hidden="true" />
                </span>
                <span>Cảm biến DHT22</span>
              </div>
              <span
                className={`text-[0.86rem] font-extrabold ${
                  !showLiveMetrics
                    ? 'text-slate-500'
                    : dhtStatus.tone === 'safe'
                      ? 'text-[#0D9488]'
                      : 'text-[#D97706]'
                }`}
              >
                {dhtStatus.label}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div
                className={`rounded-xl p-3.5 border ${
                  darkMode ? 'bg-slate-800 border-slate-700' : 'bg-[#FFF7ED]/60 border-orange-200/70'
                }`}
              >
                <p className="text-[0.82rem] font-semibold opacity-75 flex items-center gap-1">
                  <Thermometer className="w-3.5 h-3.5 text-[#EA580C]" aria-hidden="true" />
                  <span>Nhiệt độ</span>
                </p>
                <p className="text-[2rem] font-extrabold leading-tight tabular-nums mt-0.5 text-[#C2410C] dark:text-orange-300">
                  {showLiveMetrics ? `${environment.temperature.toFixed(1)}°C` : '--'}
                </p>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  darkMode ? 'bg-slate-800 border-slate-700' : 'bg-[#EFF6FF]/70 border-blue-200/70'
                }`}
              >
                <p className="text-[0.82rem] font-semibold opacity-75 flex items-center gap-1">
                  <Droplets className="w-3.5 h-3.5 text-[#0284C7]" aria-hidden="true" />
                  <span>Độ ẩm</span>
                </p>
                <p className="text-[2rem] font-extrabold leading-tight tabular-nums mt-0.5 text-[#0056B3] dark:text-sky-300">
                  {showLiveMetrics ? `${environment.humidity}%` : '--'}
                </p>
              </div>
            </div>
          </div>

          <div
            className={`rounded-xl p-3.5 border text-[0.88rem] leading-snug ${
              darkMode
                ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
            }`}
          >
            <strong>Đánh giá DHT22:</strong> {dhtStatus.advice}
          </div>
        </article>

        {/* Card 3: 3-Level Fan Control (Auto vs Manual with Admin RBAC) */}
        <article
          className={`rounded-[22px] p-6 border-2 shadow-sm flex flex-col justify-between gap-4 ${
            showLiveMetrics && purifier.on ? 'border-[#0D9488]/50' : 'border-slate-300/70'
          } ${cardClass}`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 font-bold text-[1.05rem]">
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    showLiveMetrics && purifier.on
                      ? 'bg-[#0D9488] text-white'
                      : 'bg-[#DCFCE7] text-[#15803D]'
                  }`}
                >
                  {showLiveMetrics && purifier.on ? (
                    <Fan className="w-5 h-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Leaf className="w-5 h-5" aria-hidden="true" />
                  )}
                </span>
                <span>Điều khiển quạt 3 mức</span>
              </div>
              <span className="text-[0.82rem] font-extrabold text-[#0D9488]">
                {fanMode === 'manual' ? 'THỦ CÔNG' : 'TỰ ĐỘNG'}
              </span>
            </div>

            <div
              className={`mt-4 rounded-xl p-4 text-white ${
                !showLiveMetrics
                  ? 'bg-slate-600'
                  : purifier.on
                    ? 'bg-[#0F766E]'
                    : 'bg-[#15803D]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[0.78rem] uppercase tracking-wide text-white/85 font-bold flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Trạng thái quạt</span>
                </p>
                <span className="px-2.5 py-0.5 rounded-lg bg-white/20 text-[0.84rem] font-extrabold tabular-nums">
                  {showLiveMetrics ? fanSpeedText : '--'}
                </span>
              </div>
              <p className="text-[1.08rem] font-extrabold mt-1.5">
                {showLiveMetrics ? purifier.levelLabel : 'Chờ ESP32 Online'}
              </p>
            </div>
          </div>

          {/* Mode Toggle + 0/1/2/3 Level Buttons */}
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!isAdmin || busyFan}
                onClick={() => void handleFanAction('auto')}
                className={`min-h-[40px] rounded-xl border font-bold text-[0.84rem] transition-colors disabled:opacity-60 ${
                  fanMode === 'auto'
                    ? 'bg-[#0D9488] border-[#0D9488] text-white'
                    : darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-200'
                      : 'bg-[#F8FAFC] border-slate-300 text-[#334155]'
                }`}
              >
                Chế độ Tự động
              </button>
              <button
                type="button"
                disabled={!isAdmin || busyFan}
                onClick={() => void handleFanAction('manual', purifier.level)}
                className={`min-h-[40px] rounded-xl border font-bold text-[0.84rem] transition-colors disabled:opacity-60 ${
                  fanMode === 'manual'
                    ? 'bg-[#0056B3] border-[#0056B3] text-white'
                    : darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-200'
                      : 'bg-[#F8FAFC] border-slate-300 text-[#334155]'
                }`}
              >
                Chế độ Thủ công
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {([0, 1, 2, 3] as PurifierLevel[]).map((lv) => {
                const active = showLiveMetrics && purifier.level === lv;
                return (
                  <button
                    key={lv}
                    type="button"
                    disabled={!isAdmin || busyFan}
                    onClick={() => void handleFanAction('manual', lv)}
                    className={`min-h-[42px] rounded-xl border text-[0.8rem] font-extrabold transition-colors disabled:opacity-60 ${
                      active
                        ? 'bg-[#CCFBF1] border-[#0D9488] text-[#0F766E]'
                        : darkMode
                          ? 'bg-slate-800 border-slate-700 text-slate-300 hover:border-[#0D9488]'
                          : 'bg-[#F8FAFC] border-slate-200 text-[#334155] hover:border-[#0D9488]'
                    }`}
                  >
                    {lv === 0 ? 'Tắt' : `Mức ${lv}`}
                  </button>
                );
              })}
            </div>

            {!isAdmin && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[0.78rem] font-semibold text-[#92400E] dark:text-amber-200 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Chỉ Quản trị viên (Admin) được đổi chế độ/tốc độ quạt.</span>
                </span>
                {onOpenAuth && (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="font-extrabold underline whitespace-nowrap"
                  >
                    Đăng nhập Admin
                  </button>
                )}
              </div>
            )}
          </div>
        </article>
      </div>

      {/* Extensible Extra Sensors (Future Hardware Support) */}
      {showLiveMetrics &&
        Array.isArray(environment.extraSensors) &&
        environment.extraSensors.length > 0 && (
          <div className={`rounded-[22px] border p-5 shadow-sm ${cardClass}`}>
            <div className="flex items-center gap-2 font-extrabold text-[1.02rem] mb-3">
              <Cpu className="w-5 h-5 text-[#0D9488]" aria-hidden="true" />
              <span>Cảm biến mở rộng từ phần cứng (extraSensors)</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {environment.extraSensors.map((sensor) => (
                <div
                  key={sensor.id}
                  className={`rounded-xl border p-3 ${
                    darkMode ? 'bg-slate-800 border-slate-700' : 'bg-[#F8FAFC] border-slate-200'
                  }`}
                >
                  <p className="text-[0.8rem] font-bold opacity-75">{sensor.label}</p>
                  <p className="text-[1.3rem] font-extrabold tabular-nums mt-0.5">
                    {sensor.value}{' '}
                    <span className="text-[0.82rem] font-semibold opacity-75">{sensor.unit}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

      {/* Time-Series History Chart */}
      <div className={`rounded-[24px] border p-6 shadow-sm flex flex-col gap-4 ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[1.22rem] font-extrabold flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#0D9488]" aria-hidden="true" />
              <span>Biểu đồ lịch sử theo thời gian ({dataMode})</span>
            </h3>
            <p className="text-[0.86rem] opacity-75">
              Theo dõi biến thiên Nhiệt độ (°C), Độ ẩm (%) và Tín hiệu MQ-135 (ADC) — hiển thị {chartPoints.length} mốc gần nhất.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'temp', label: 'Nhiệt độ (°C)' },
                { id: 'hum', label: 'Độ ẩm (%)' },
                { id: 'adc', label: 'MQ-135 (ADC)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setChartFilter(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-[0.82rem] font-bold border transition-colors ${
                  chartFilter === tab.id
                    ? 'bg-[#0D9488] border-[#0D9488] text-white'
                    : darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-300'
                      : 'bg-[#F8FAFC] border-slate-200 text-[#334155]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {chartPoints.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-[0.94rem] opacity-75 font-semibold">
            Chưa có chuỗi điểm lịch sử nào trong chế độ {dataMode}. Khi ESP32 gửi dữ liệu mới (hoặc chuyển sang SIMULATION), biểu đồ sẽ tự động vẽ theo thời gian thực.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              role="img"
              aria-label="Biểu đồ đường theo dõi nhiệt độ, độ ẩm và MQ-135 theo thời gian"
              className="w-full min-w-[540px] h-auto"
            >
              {/* Horizontal Grid Lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                const y = padT + step * plotH;
                return (
                  <line
                    key={step}
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke={darkMode ? '#334155' : '#E2E8F0'}
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                );
              })}

              {/* Temperature line */}
              {(chartFilter === 'all' || chartFilter === 'temp') && tempLine && (
                <polyline
                  fill="none"
                  stroke="#EA580C"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={tempLine}
                />
              )}

              {/* Humidity line */}
              {(chartFilter === 'all' || chartFilter === 'hum') && humLine && (
                <polyline
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={humLine}
                />
              )}

              {/* MQ-135 ADC line */}
              {(chartFilter === 'all' || chartFilter === 'adc') && adcLine && (
                <polyline
                  fill="none"
                  stroke="#0D9488"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={adcLine}
                />
              )}

              {/* X-Axis Timestamps */}
              {chartPoints.map((pt, idx) => {
                if (
                  chartPoints.length > 8 &&
                  idx % 2 !== 0 &&
                  idx !== chartPoints.length - 1
                ) {
                  return null;
                }
                const x =
                  chartPoints.length === 1
                    ? padL + plotW / 2
                    : padL + (idx / (chartPoints.length - 1)) * plotW;
                return (
                  <text
                    key={pt.id}
                    x={x}
                    y={svgH - 8}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill={darkMode ? '#94A3B8' : '#475569'}
                  >
                    {pt.timeLabel}
                  </text>
                );
              })}
            </svg>

            <div className="flex flex-wrap items-center gap-5 text-[0.82rem] font-bold pt-2">
              <span className="flex items-center gap-1.5 text-[#EA580C]">
                <span className="w-3 h-3 rounded-full bg-[#EA580C]" />
                <span>Nhiệt độ (°C: 15–45)</span>
              </span>
              <span className="flex items-center gap-1.5 text-[#0284C7]">
                <span className="w-3 h-3 rounded-full bg-[#0284C7]" />
                <span>Độ ẩm (%: 20–100)</span>
              </span>
              <span className="flex items-center gap-1.5 text-[#0D9488]">
                <span className="w-3 h-3 rounded-full bg-[#0D9488]" />
                <span>MQ-135 (ADC: 0–4095)</span>
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
