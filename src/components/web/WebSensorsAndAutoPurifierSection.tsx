import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  Droplets,
  Fan,
  Info,
  Lock,
  Thermometer,
  Wifi,
  WifiOff,
  Wind,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import type {
  DeviceConnectionStatus,
  EnvironmentHistoryPoint,
  FanMode,
  PurifierLevel,
  SmartHealthState,
  UserRole,
} from '../../types/health';
import { evaluateDht22Comfort } from '../../utils/healthLogic';
import {
  canPerformCaregiverAction,
  DEFAULT_DEVICE_ID,
  evaluateMq135AirQuality,
  FAN_LEVEL_NAMES,
  resolveFanDriverStatus,
} from '../../utils/telemetryModeLogic';

interface WebSensorsAndAutoPurifierSectionProps {
  state: SmartHealthState;
  darkMode: boolean;
  deviceStatus: DeviceConnectionStatus;
  esp32LastUpdatedDisplay: string;
  esp32Reason: string;
  sensorHistory: EnvironmentHistoryPoint[];
  fanMode: FanMode;
  userRole?: UserRole | null;
  rtdbError?: string | null;
  onChangeFanControl: (nextMode: FanMode, nextLevel?: PurifierLevel) => Promise<void>;
  onOpenAuth?: () => void;
}

type ChartSeriesFilter = 'all' | 'temp' | 'hum' | 'adc';

export function WebSensorsAndAutoPurifierSection({
  state,
  darkMode,
  deviceStatus,
  esp32LastUpdatedDisplay,
  esp32Reason,
  sensorHistory,
  fanMode,
  userRole,
  rtdbError = null,
  onChangeFanControl,
  onOpenAuth,
}: WebSensorsAndAutoPurifierSectionProps) {
  const [busyFan, setBusyFan] = useState(false);
  const [chartFilter, setChartFilter] = useState<ChartSeriesFilter>('all');

  const { environment, purifier } = state;
  const showLiveMetrics = deviceStatus === 'ONLINE';
  const canControlFan = canPerformCaregiverAction(userRole);
  const mq135Adc = environment.mq135Adc ?? 0;

  const fanDriver = resolveFanDriverStatus({
    mode: purifier.fanMode ?? environment.fanMode ?? fanMode,
    requestedLevel:
      purifier.requestedLevel ?? environment.fanRequestedLevel ?? purifier.level,
    driverReady: purifier.driverReady ?? environment.fanDriverReady,
    actualLevel: purifier.actualLevel ?? environment.fanActualLevel,
  });

  const airEval = showLiveMetrics
    ? evaluateMq135AirQuality(mq135Adc, environment.aqi, {
        baselineAdc: state.adminHardwareConfig?.mq135BaselineAdc,
        alertThresholdAdc: state.adminHardwareConfig?.mq135AlertThresholdAdc,
      })
    : {
        label: deviceStatus === 'WAITING' ? 'Đang chờ dữ liệu' : 'Thiết bị OFFLINE',
        tone: 'warning' as const,
        advice:
          deviceStatus === 'WAITING'
            ? `Đang chờ gói dữ liệu đầu tiên từ ${DEFAULT_DEVICE_ID}.`
            : 'Không hiển thị chỉ số cũ như dữ liệu trực tiếp khi ESP32 ngoại tuyến.',
        recommendedLevel: 0 as PurifierLevel,
      };

  const dhtStatus = showLiveMetrics
    ? evaluateDht22Comfort(environment.temperature, environment.humidity)
    : {
        label: deviceStatus === 'WAITING' ? 'Chờ tín hiệu' : 'OFFLINE',
        tone: 'warning' as const,
        advice:
          deviceStatus === 'WAITING'
            ? 'Chưa nhận gói DHT22 đầu tiên từ thiết bị.'
            : 'Chưa nhận gói DHT22 mới từ thiết bị.',
      };

  const handleFanAction = async (nextMode: FanMode, nextLevel?: PurifierLevel) => {
    if (!canControlFan || busyFan) return;
    setBusyFan(true);
    try {
      await onChangeFanControl(nextMode, nextLevel);
    } finally {
      setBusyFan(false);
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
      id="giam-sat-khong-khi"
      aria-label="Giám sát không khí & Quạt lọc"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6"
    >
      {/* Section Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.9rem] font-bold text-[#0D9488] flex items-center gap-1.5">
            {deviceStatus === 'ONLINE' ? (
              <Wifi className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
            ) : deviceStatus === 'WAITING' ? (
              <Clock className="w-4 h-4 text-[#0284C7] shrink-0" aria-hidden="true" />
            ) : (
              <WifiOff className="w-4 h-4 text-[#DC2626] shrink-0" aria-hidden="true" />
            )}
            <span>
              Thiết bị {DEFAULT_DEVICE_ID} ·{' '}
              {deviceStatus === 'ONLINE'
                ? `ONLINE (Cập nhật: ${esp32LastUpdatedDisplay})`
                : deviceStatus === 'WAITING'
                  ? 'Đang chờ dữ liệu từ phần cứng'
                  : `OFFLINE (Cuối: ${esp32LastUpdatedDisplay})`}
            </span>
          </p>
          <h2 className="text-[1.75rem] sm:text-[1.85rem] font-extrabold tracking-tight">
            Giám Sát Không Khí &amp; Quạt Lọc 3 Mức
          </h2>
        </div>
      </div>

      {/* Waiting or Offline Banner */}
      {deviceStatus === 'WAITING' && (
        <div
          role="status"
          className={`rounded-2xl border-2 px-5 py-4 flex items-start gap-3 ${
            darkMode
              ? 'bg-sky-950/40 border-sky-700 text-sky-200'
              : 'bg-[#EFF6FF] border-sky-300 text-[#1E3A8A]'
          }`}
        >
          <Clock className="w-6 h-6 shrink-0 mt-0.5 text-[#0284C7]" aria-hidden="true" />
          <div>
            <p className="font-extrabold text-[1rem]">
              Đang chờ dữ liệu từ thiết bị {DEFAULT_DEVICE_ID}
            </p>
            <p className="text-[0.9rem] mt-0.5">{esp32Reason}</p>
          </div>
        </div>
      )}

      {deviceStatus === 'OFFLINE' && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEF2F2] dark:bg-red-950/50 border-2 border-[#DC2626] px-5 py-4 text-[#991B1B] dark:text-red-200 flex items-start gap-3"
        >
          <WifiOff className="w-6 h-6 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
          <div>
            <p className="font-extrabold text-[1rem]">
              {DEFAULT_DEVICE_ID} OFFLINE — Ngừng hiển thị chỉ số cũ như dữ liệu trực tiếp
            </p>
            <p className="text-[0.9rem] mt-0.5">
              Thời gian cập nhật cuối cùng: <strong className="tabular-nums">{esp32LastUpdatedDisplay}</strong> · {esp32Reason}
            </p>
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

      {/* 3 Main Cards: MQ-135 (ADC), DHT22 (Temp/Hum), 3-Level Fan with driver_ready gate */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card 1: MQ-135 */}
        <article
          className={`rounded-[22px] p-6 border shadow-sm flex flex-col justify-between gap-4 ${cardClass}`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 font-bold text-[1.06rem]">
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
                  Mức khí quy đổi
                </p>
                <p className="text-[1.75rem] font-extrabold leading-tight tabular-nums mt-0.5">
                  {showLiveMetrics ? environment.aqi : '--'}{' '}
                  <span className="text-[0.82rem] font-semibold opacity-75">AQI</span>
                </p>
              </div>
            </div>

            {showLiveMetrics && environment.hasDustSensor ? (
              <div className="mt-3 rounded-xl p-3 border border-teal-200 bg-[#F0FDFA] text-[#0F766E] flex items-center justify-between">
                <span className="text-[0.84rem] font-bold">Bụi mịn PM2.5:</span>
                <span className="text-[1.1rem] font-extrabold tabular-nums">
                  {(environment.pm25 ?? 0).toFixed(1)} µg/m³
                </span>
              </div>
            ) : (
              <div
                className={`mt-3 rounded-xl p-3 border text-[0.84rem] flex items-start gap-2 ${
                  darkMode
                    ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                    : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                }`}
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#0D9488]" aria-hidden="true" />
                <span>
                  MQ-135 đo nồng độ khí, mùi và khói theo tín hiệu ADC — không dùng để hiển thị bụi mịn PM2.5 nếu chưa gắn cảm biến bụi.
                </span>
              </div>
            )}
          </div>

          <p className={`text-[0.9rem] leading-snug ${darkMode ? 'text-slate-300' : 'text-[#475569]'}`}>
            {airEval.advice}
          </p>
        </article>

        {/* Card 2: DHT22 */}
        <article
          className={`rounded-[22px] p-6 border shadow-sm flex flex-col justify-between gap-4 ${cardClass}`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 font-bold text-[1.06rem]">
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
            className={`rounded-xl p-3.5 border text-[0.9rem] leading-snug ${
              darkMode
                ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
            }`}
          >
            <strong>Đánh giá DHT22:</strong> {dhtStatus.advice}
          </div>
        </article>

        {/* Card 3: Fan Control (3 Levels: Thấp, Trung bình, Cao + Strict driver_ready Gate) */}
        <article
          className={`rounded-[22px] p-6 border-2 shadow-sm flex flex-col justify-between gap-4 ${
            showLiveMetrics && fanDriver.confirmed && (fanDriver.activeLevel ?? 0) > 0
              ? 'border-[#0D9488]/50'
              : 'border-slate-300/70'
          } ${cardClass}`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 font-bold text-[1.06rem]">
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    showLiveMetrics && fanDriver.confirmed && (fanDriver.activeLevel ?? 0) > 0
                      ? 'bg-[#0D9488] text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  <Fan className="w-5 h-5" aria-hidden="true" />
                </span>
                <span>Quạt lọc khí 3 mức</span>
              </div>
              <span className="text-[0.84rem] font-extrabold text-[#0D9488]">
                {fanDriver.modeLabel}
              </span>
            </div>

            <div
              className={`mt-4 rounded-xl p-4 text-white ${
                !showLiveMetrics
                  ? 'bg-slate-600'
                  : !fanDriver.confirmed
                    ? 'bg-[#B45309]'
                    : (fanDriver.activeLevel ?? 0) > 0
                      ? 'bg-[#0F766E]'
                      : 'bg-[#15803D]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[0.78rem] uppercase tracking-wide text-white/90 font-bold flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {!showLiveMetrics
                      ? 'Trạng thái quạt'
                      : fanDriver.confirmed
                        ? 'Driver động cơ: Sẵn sàng'
                        : 'Chờ xác nhận driver động cơ'}
                  </span>
                </p>
                <span className="px-2.5 py-0.5 rounded-lg bg-white/20 text-[0.84rem] font-extrabold">
                  {!showLiveMetrics
                    ? '--'
                    : fanDriver.confirmed
                      ? fanDriver.activeLabel
                      : 'Chưa xác nhận'}
                </span>
              </div>
              <p className="text-[1rem] font-extrabold mt-2 leading-snug">
                {!showLiveMetrics
                  ? deviceStatus === 'WAITING'
                    ? 'Đang chờ dữ liệu từ ESP32'
                    : 'Thiết bị đang OFFLINE'
                  : fanDriver.statusMessage}
              </p>
            </div>
          </div>

          {/* Mode Toggle + 3 Levels (Thấp / Trung bình / Cao) */}
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!canControlFan || busyFan}
                onClick={() => void handleFanAction('auto')}
                className={`min-h-[44px] rounded-xl border font-bold text-[0.88rem] transition-colors disabled:opacity-60 ${
                  fanDriver.modeLabel === 'TỰ ĐỘNG'
                    ? 'bg-[#0D9488] border-[#0D9488] text-white'
                    : darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-200'
                      : 'bg-[#F8FAFC] border-slate-300 text-[#334155]'
                }`}
              >
                TỰ ĐỘNG (Mặc định)
              </button>
              <button
                type="button"
                disabled={!canControlFan || busyFan}
                onClick={() =>
                  void handleFanAction('manual', fanDriver.requestedLevel || 1)
                }
                className={`min-h-[44px] rounded-xl border font-bold text-[0.88rem] transition-colors disabled:opacity-60 ${
                  fanDriver.modeLabel === 'THỦ CÔNG'
                    ? 'bg-[#0056B3] border-[#0056B3] text-white'
                    : darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-200'
                      : 'bg-[#F8FAFC] border-slate-300 text-[#334155]'
                }`}
              >
                THỦ CÔNG
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {([0, 1, 2, 3] as PurifierLevel[]).map((lv) => {
                const isRequested = fanDriver.requestedLevel === lv;
                const isConfirmedActive =
                  showLiveMetrics &&
                  fanDriver.confirmed &&
                  fanDriver.activeLevel === lv;
                return (
                  <button
                    key={lv}
                    type="button"
                    disabled={!canControlFan || busyFan}
                    onClick={() => void handleFanAction('manual', lv)}
                    className={`min-h-[44px] rounded-xl border text-[0.8rem] font-extrabold transition-colors disabled:opacity-60 px-1 ${
                      isConfirmedActive
                        ? 'bg-[#0D9488] border-[#0D9488] text-white'
                        : isRequested && !fanDriver.confirmed
                          ? 'bg-[#FFFBEB] border-[#D97706] text-[#92400E]'
                          : darkMode
                            ? 'bg-slate-800 border-slate-700 text-slate-300 hover:border-[#0D9488]'
                            : 'bg-[#F8FAFC] border-slate-200 text-[#334155] hover:border-[#0D9488]'
                    }`}
                  >
                    {lv === 0 ? 'Tắt' : FAN_LEVEL_NAMES[lv]}
                  </button>
                );
              })}
            </div>

            {!canControlFan && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[0.82rem] font-semibold text-[#92400E] dark:text-amber-200 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Đăng nhập Người chăm sóc hoặc Admin để chỉnh quạt.</span>
                </span>
                {onOpenAuth && (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="font-extrabold underline whitespace-nowrap"
                  >
                    Đăng nhập
                  </button>
                )}
              </div>
            )}
          </div>
        </article>
      </div>

      {/* Extra Sensors */}
      {showLiveMetrics &&
        Array.isArray(environment.extraSensors) &&
        environment.extraSensors.length > 0 && (
          <div className={`rounded-[22px] border p-5 shadow-sm ${cardClass}`}>
            <div className="flex items-center gap-2 font-extrabold text-[1.02rem] mb-3">
              <Cpu className="w-5 h-5 text-[#0D9488]" aria-hidden="true" />
              <span>Cảm biến mở rộng từ thiết bị</span>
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
              <span>Biểu đồ lịch sử cảm biến theo thời gian</span>
            </h3>
            <p className="text-[0.88rem] opacity-75">
              Dữ liệu thực tế từ {DEFAULT_DEVICE_ID} — hiển thị {chartPoints.length} mốc gần nhất.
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
                className={`min-h-[42px] px-3.5 py-1.5 rounded-xl text-[0.86rem] font-bold border transition-colors ${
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
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-[0.96rem] opacity-80 font-semibold">
            Đang chờ dữ liệu lịch sử thực tế từ {DEFAULT_DEVICE_ID}. Khi ESP32 gửi các gói đo lên Firebase, biểu đồ sẽ tự động hiển thị tại đây.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              role="img"
              aria-label="Biểu đồ đường theo dõi nhiệt độ, độ ẩm và MQ-135 theo thời gian"
              className="w-full min-w-[540px] h-auto"
            >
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

            <div className="flex flex-wrap items-center gap-5 text-[0.84rem] font-bold pt-2">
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
