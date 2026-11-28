import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Droplets,
  Fan,
  Pill,
  Thermometer,
  Wifi,
  WifiOff,
  Wind,
} from 'lucide-react';
import type {
  AlertCenterItem,
  AppView,
  AutoPurifierStatus,
  DataMode,
  DayPeriod,
  EnvironmentReading,
  MedicationDose,
} from '../../types/health';
import { DAY_PERIODS, getNextPriorityDose, getTrayNumberForPeriod } from '../../utils/healthLogic';
import {
  evaluateMq135AirQuality,
  getDispenseStateMeta,
} from '../../utils/telemetryModeLogic';

interface WebOverviewDashboardProps {
  darkMode: boolean;
  dataMode: DataMode;
  isEsp32Online: boolean;
  esp32StatusLabel: 'ONLINE' | 'OFFLINE';
  esp32LastUpdatedDisplay: string;
  esp32Reason: string;
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  doses: MedicationDose[];
  alerts: AlertCenterItem[];
  onSelectView: (view: AppView) => void;
}

export function WebOverviewDashboard({
  darkMode,
  dataMode,
  isEsp32Online,
  esp32StatusLabel,
  esp32LastUpdatedDisplay,
  esp32Reason,
  environment,
  purifier,
  doses,
  alerts,
  onSelectView,
}: WebOverviewDashboardProps) {
  const showLiveNumbers = dataMode === 'SIMULATION' || isEsp32Online;
  const mq135Adc = environment.mq135Adc ?? 0;
  const airEval = evaluateMq135AirQuality(mq135Adc, environment.aqi);
  const nextDose = getNextPriorityDose(doses);
  const latestAlert = alerts[0] ?? null;

  const surfaceClass = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200 text-[#0F172A]';
  const mutedTileClass = darkMode
    ? 'bg-slate-800/90 border-slate-700 text-slate-100'
    : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A]';

  const getRepresentativeDoseForPeriod = (period: DayPeriod): MedicationDose | null => {
    const items = doses.filter((d) => d.period === period);
    if (items.length === 0) return null;
    const activeOrFailed = items.find(
      (d) =>
        d.dispenseState === 'failed' ||
        d.dispenseState === 'dispensed' ||
        d.dispenseState === 'dispensing' ||
        d.dispenseState === 'due' ||
        d.alarmActive
    );
    if (activeOrFailed) return activeOrFailed;
    const pending = items.find((d) => !d.taken);
    return pending || items[0];
  };

  return (
    <section
      aria-label="Dashboard tổng quan theo thời gian thực"
      className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-8 pb-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <p className="text-[0.86rem] font-bold text-[#0D9488] uppercase tracking-wider">
            Bảng điều khiển tổng quan · {dataMode === 'REAL' ? 'Dữ liệu ESP32 Thực tế (REAL)' : 'Dữ liệu Mô phỏng (SIMULATION)'}
          </p>
          <h2 className="text-[1.45rem] sm:text-[1.65rem] font-extrabold tracking-tight">
            Tổng quan môi trường, 4 khay thuốc &amp; cảnh báo
          </h2>
        </div>

        <button
          type="button"
          onClick={() => onSelectView('sensors')}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-[0.9rem] flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <span>Xem biểu đồ &amp; điều khiển quạt</span>
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>
      </div>

      {/* Offline warning bar when REAL mode and ESP32 disconnected */}
      {dataMode === 'REAL' && !isEsp32Online && (
        <div
          role="status"
          className="mb-4 rounded-2xl border-2 border-[#DC2626] bg-[#FEF2F2] dark:bg-red-950/50 px-5 py-3.5 text-[#991B1B] dark:text-red-200 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <WifiOff className="w-5 h-5 shrink-0 text-[#DC2626]" aria-hidden="true" />
            <div>
              <p className="font-extrabold text-[0.98rem]">
                ESP32 OFFLINE — Ngừng hiển thị chỉ số cũ như dữ liệu trực tiếp
              </p>
              <p className="text-[0.86rem] font-medium opacity-90">
                Cập nhật cuối: <strong className="tabular-nums">{esp32LastUpdatedDisplay}</strong> · {esp32Reason}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSelectView('settings')}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-red-300 text-[#991B1B] dark:text-red-200 font-bold text-[0.86rem] whitespace-nowrap"
          >
            Kiểm tra kết nối ESP32
          </button>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className={`rounded-[24px] border p-5 shadow-sm ${surfaceClass}`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
          {/* 1. ESP32 Status */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.82rem] font-bold opacity-80">
              <span>Trạng thái ESP32</span>
              {esp32StatusLabel === 'ONLINE' ? (
                <Wifi className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
              ) : (
                <WifiOff className="w-4 h-4 text-[#DC2626] shrink-0" aria-hidden="true" />
              )}
            </div>
            <div>
              <p
                className={`text-[1.25rem] font-extrabold leading-tight ${
                  esp32StatusLabel === 'ONLINE' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                }`}
              >
                {dataMode === 'SIMULATION' ? 'MÔ PHỎNG' : `ESP32 ${esp32StatusLabel}`}
              </p>
              <p className="text-[0.78rem] opacity-80 mt-1 tabular-nums truncate">
                Cuối: {esp32LastUpdatedDisplay}
              </p>
            </div>
          </div>

          {/* 2. Temperature DHT22 */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.82rem] font-bold opacity-80">
              <span>Nhiệt độ DHT22</span>
              <Thermometer className="w-4 h-4 text-[#EA580C] shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[1.75rem] font-extrabold leading-tight tabular-nums text-[#C2410C] dark:text-orange-300">
                {showLiveNumbers ? `${environment.temperature.toFixed(1)}°C` : '--'}
              </p>
              <p className="text-[0.78rem] opacity-75 mt-0.5">
                {showLiveNumbers ? 'Ngưỡng tốt: 24–28°C' : 'Đang OFFLINE'}
              </p>
            </div>
          </div>

          {/* 3. Humidity DHT22 */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.82rem] font-bold opacity-80">
              <span>Độ ẩm DHT22</span>
              <Droplets className="w-4 h-4 text-[#0284C7] shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[1.75rem] font-extrabold leading-tight tabular-nums text-[#0056B3] dark:text-sky-300">
                {showLiveNumbers ? `${environment.humidity}%` : '--'}
              </p>
              <p className="text-[0.78rem] opacity-75 mt-0.5">
                {showLiveNumbers ? 'Ngưỡng tốt: 45–65%' : 'Đang OFFLINE'}
              </p>
            </div>
          </div>

          {/* 4. MQ-135 Signal (ADC) */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.82rem] font-bold opacity-80">
              <span>Tín hiệu MQ-135</span>
              <Activity className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[1.55rem] font-extrabold leading-tight tabular-nums">
                {showLiveNumbers ? `${mq135Adc}` : '--'}{' '}
                <span className="text-[0.82rem] font-bold opacity-75">ADC</span>
              </p>
              <p className="text-[0.76rem] opacity-75 mt-0.5">
                {showLiveNumbers ? `~${environment.mq135Ppm} ppm (Khí/mùi)` : 'Chưa có tín hiệu'}
              </p>
            </div>
          </div>

          {/* 5. Air Quality Rating */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.82rem] font-bold opacity-80">
              <span>Đánh giá khí</span>
              <Wind className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p
                className={`text-[1.06rem] font-extrabold leading-snug ${
                  !showLiveNumbers
                    ? 'text-slate-500'
                    : airEval.tone === 'safe'
                      ? 'text-[#0D9488]'
                      : airEval.tone === 'warning'
                        ? 'text-[#D97706]'
                        : 'text-[#DC2626]'
                }`}
              >
                {showLiveNumbers ? airEval.label : 'Không xác định'}
              </p>
              <p className="text-[0.76rem] opacity-75 mt-1">
                {showLiveNumbers
                  ? environment.hasDustSensor
                    ? `PM2.5: ${(environment.pm25 ?? 0).toFixed(1)} µg/m³`
                    : 'Không gắn cảm biến bụi PM2.5'
                  : 'Cần ESP32 Online'}
              </p>
            </div>
          </div>

          {/* 6. Fan Status & Level 1/2/3 */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.82rem] font-bold opacity-80">
              <span>Quạt lọc khí</span>
              <Fan
                className={`w-4 h-4 shrink-0 ${
                  showLiveNumbers && purifier.on ? 'text-[#0D9488] animate-spin' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
            </div>
            <div>
              <p className="text-[1.12rem] font-extrabold leading-tight">
                {!showLiveNumbers
                  ? '--'
                  : purifier.level === 0
                    ? 'Nghỉ / Tắt'
                    : `Bật · Mức ${purifier.level}/3`}
              </p>
              <p className="text-[0.76rem] opacity-75 mt-1">
                {showLiveNumbers
                  ? purifier.fanMode === 'manual'
                    ? 'Điều khiển Thủ công'
                    : 'Tự động theo MQ-135'
                  : 'Đang chờ tín hiệu'}
              </p>
            </div>
          </div>
        </div>

        {/* Lower Row: 4 Medication Trays Status + Next Schedule + Latest Alert */}
        <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-700 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 7. Status of 4 medication trays */}
          <div className="lg:col-span-6 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[0.88rem] font-extrabold flex items-center gap-1.5">
                <Pill className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                <span>Trạng thái 4 khay thuốc</span>
              </span>
              <button
                type="button"
                onClick={() => onSelectView('trays')}
                className="text-[0.82rem] font-bold text-[#0056B3] dark:text-sky-300 hover:underline"
              >
                Mở chi tiết →
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {DAY_PERIODS.map((period) => {
                const trayNum = getTrayNumberForPeriod(period);
                const rep = getRepresentativeDoseForPeriod(period);
                const meta = rep ? getDispenseStateMeta(rep) : null;
                const badgeColor =
                  meta?.tone === 'green'
                    ? 'text-[#15803D] bg-[#F0FDF4] border-green-200 dark:bg-green-950/40 dark:border-green-800 dark:text-green-300'
                    : meta?.tone === 'red'
                      ? 'text-[#DC2626] bg-[#FEF2F2] border-red-200 dark:bg-red-950/40 dark:border-red-800 dark:text-red-300'
                      : meta?.tone === 'teal' || meta?.tone === 'amber'
                        ? 'text-[#B45309] bg-[#FFFBEB] border-amber-200 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                        : darkMode
                          ? 'bg-slate-800 border-slate-700 text-slate-200'
                          : 'bg-[#F8FAFC] border-slate-200 text-[#334155]';

                return (
                  <button
                    key={period}
                    type="button"
                    onClick={() => onSelectView('trays')}
                    className={`rounded-xl border p-2.5 text-left transition-colors hover:border-[#0D9488] ${badgeColor}`}
                  >
                    <p className="text-[0.78rem] font-extrabold">
                      Khay {trayNum} · {period}
                    </p>
                    <p className="text-[0.8rem] font-bold mt-0.5 truncate">
                      {meta?.label || 'Chưa cài'}
                    </p>
                    <p className="text-[0.74rem] opacity-80 tabular-nums mt-0.5">
                      {rep ? rep.time : '--:--'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 8. Next Medication Schedule */}
          <div className={`lg:col-span-3 rounded-2xl border p-3.5 flex flex-col justify-between gap-1.5 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.82rem] font-bold opacity-80">
              <span>Lịch uống thuốc tiếp theo</span>
              <Clock className="w-4 h-4 text-[#0056B3] shrink-0" aria-hidden="true" />
            </div>
            {nextDose ? (
              <div>
                <p className="text-[1.15rem] font-extrabold tabular-nums text-[#0056B3] dark:text-sky-300">
                  {nextDose.time} · Khay {nextDose.trayNumber} ({nextDose.period})
                </p>
                <p className="text-[0.86rem] font-bold truncate mt-0.5">
                  {nextDose.medicineName} ({nextDose.quantity || '1 viên'})
                </p>
                {nextDose.preMealNote && (
                  <p className="text-[0.76rem] text-[#B45309] dark:text-amber-300 truncate mt-0.5">
                    {nextDose.preMealNote}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[0.94rem] font-bold text-[#16A34A]">
                Đã xác nhận uống đủ các cữ hôm nay
              </p>
            )}
          </div>

          {/* 9. Latest Alert */}
          <button
            type="button"
            onClick={() => onSelectView('alerts')}
            className={`lg:col-span-3 rounded-2xl border p-3.5 text-left flex flex-col justify-between gap-1.5 hover:border-[#0D9488] transition-colors ${
              latestAlert && latestAlert.status !== 'resolved'
                ? latestAlert.severity === 'critical'
                  ? 'bg-[#FEF2F2] border-red-300 text-[#991B1B] dark:bg-red-950/40 dark:border-red-800 dark:text-red-200'
                  : 'bg-[#FFFBEB] border-amber-300 text-[#92400E] dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200'
                : mutedTileClass
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[0.82rem] font-bold opacity-85">
              <span>Cảnh báo mới nhất</span>
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            </div>
            {latestAlert ? (
              <div>
                <p className="text-[0.92rem] font-extrabold leading-snug truncate">
                  {latestAlert.categoryLabel}: {latestAlert.title}
                </p>
                <p className="text-[0.76rem] opacity-85 mt-0.5 truncate">
                  {latestAlert.timestamp} · {latestAlert.status === 'resolved' ? 'Đã xử lý' : latestAlert.status === 'acknowledged' ? 'Đã xem' : 'Mới'}
                </p>
              </div>
            ) : (
              <p className="text-[0.88rem] font-semibold opacity-80">
                Chưa có cảnh báo nào ở chế độ {dataMode}.
              </p>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
