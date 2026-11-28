import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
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
  AdminHardwareConfig,
  AlertCenterItem,
  AppView,
  AutoPurifierStatus,
  DayPeriod,
  DeviceConnectionStatus,
  EnvironmentReading,
  MedicationDose,
} from '../../types/health';
import {
  DAY_PERIODS,
  getNextPriorityDose,
  getTrayNumberForPeriod,
} from '../../utils/healthLogic';
import {
  DEFAULT_DEVICE_ID,
  evaluateMq135AirQuality,
  FAN_LEVEL_NAMES,
  getDispenseStateMeta,
  resolveFanDriverStatus,
} from '../../utils/telemetryModeLogic';

interface WebOverviewDashboardProps {
  darkMode: boolean;
  deviceStatus: DeviceConnectionStatus;
  esp32LastUpdatedDisplay: string;
  esp32Reason: string;
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  doses: MedicationDose[];
  alerts: AlertCenterItem[];
  adminHardwareConfig?: AdminHardwareConfig;
  onSelectView: (view: AppView) => void;
}

export function WebOverviewDashboard({
  darkMode,
  deviceStatus,
  esp32LastUpdatedDisplay,
  esp32Reason,
  environment,
  purifier,
  doses,
  alerts,
  adminHardwareConfig,
  onSelectView,
}: WebOverviewDashboardProps) {
  const showLiveNumbers = deviceStatus === 'ONLINE';
  const mq135Adc = environment.mq135Adc ?? 0;
  const airEval = evaluateMq135AirQuality(mq135Adc, environment.aqi, {
    baselineAdc: adminHardwareConfig?.mq135BaselineAdc,
    alertThresholdAdc: adminHardwareConfig?.mq135AlertThresholdAdc,
  });
  const nextDose = getNextPriorityDose(doses);
  const latestAlert = alerts[0] ?? null;

  const fanStatus = resolveFanDriverStatus({
    mode: purifier.fanMode ?? environment.fanMode ?? 'auto',
    requestedLevel: purifier.requestedLevel ?? environment.fanRequestedLevel ?? purifier.level,
    driverReady: purifier.driverReady ?? environment.fanDriverReady,
    actualLevel: purifier.actualLevel ?? environment.fanActualLevel,
  });

  const surfaceClass = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200 text-[#0F172A]';
  const mutedTileClass = darkMode
    ? 'bg-slate-800/90 border-slate-700 text-slate-100'
    : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A]';

  const getRepresentativeDoseForPeriod = (period: DayPeriod): MedicationDose | null => {
    const items = doses.filter((d) => d.period === period);
    if (items.length === 0) return null;
    const priority = items.find(
      (d) =>
        d.dispenseState === 'DISPENSE_FAILED' ||
        d.dispenseState === 'MISSED' ||
        d.dispenseState === 'DISPENSED' ||
        d.dispenseState === 'DISPENSING' ||
        d.dispenseState === 'MEDICINE_DUE' ||
        d.alarmActive
    );
    if (priority) return priority;
    const pending = items.find((d) => !d.taken);
    return pending || items[0];
  };

  return (
    <section
      aria-label="Tổng quan thiết bị theo thời gian thực"
      className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <p className="text-[0.86rem] font-bold text-[#0D9488] uppercase tracking-wider">
            Thiết bị {DEFAULT_DEVICE_ID} · Giám sát thời gian thực
          </p>
          <h2 className="text-[1.45rem] sm:text-[1.65rem] font-extrabold tracking-tight">
            Tổng quan sức khỏe &amp; môi trường phòng
          </h2>
        </div>

        <button
          type="button"
          onClick={() => onSelectView('air')}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-[0.92rem] flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <span>Chi tiết không khí &amp; Quạt lọc</span>
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>
      </div>

      {/* Waiting or Offline status banner */}
      {deviceStatus === 'WAITING' && (
        <div
          role="status"
          className={`mb-4 rounded-2xl border-2 px-5 py-4 flex flex-wrap items-center justify-between gap-3 ${
            darkMode
              ? 'border-sky-700 bg-sky-950/40 text-sky-200'
              : 'border-sky-300 bg-[#EFF6FF] text-[#1E3A8A]'
          }`}
        >
          <div className="flex items-center gap-3">
            <Clock className="w-5 h-5 shrink-0 text-[#0284C7]" aria-hidden="true" />
            <div>
              <p className="font-extrabold text-[1rem]">
                Đang chờ dữ liệu từ thiết bị {DEFAULT_DEVICE_ID}
              </p>
              <p className="text-[0.88rem] font-medium opacity-90">
                Hệ thống tự động nhận dữ liệu ngay khi mạch ESP32 gửi gói đo lên Firebase Realtime Database.
              </p>
            </div>
          </div>
        </div>
      )}

      {deviceStatus === 'OFFLINE' && (
        <div
          role="status"
          className="mb-4 rounded-2xl border-2 border-[#DC2626] bg-[#FEF2F2] dark:bg-red-950/50 px-5 py-4 text-[#991B1B] dark:text-red-200 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <WifiOff className="w-5 h-5 shrink-0 text-[#DC2626]" aria-hidden="true" />
            <div>
              <p className="font-extrabold text-[1rem]">
                {DEFAULT_DEVICE_ID} OFFLINE — Ngừng hiển thị dữ liệu cũ như số đo trực tiếp
              </p>
              <p className="text-[0.88rem] font-medium opacity-90">
                Thời gian cập nhật cuối: <strong className="tabular-nums">{esp32LastUpdatedDisplay}</strong> · {esp32Reason}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className={`rounded-[24px] border p-5 shadow-sm ${surfaceClass}`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
          {/* 1. Device Status */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.84rem] font-bold opacity-85">
              <span>Kết nối thiết bị</span>
              {deviceStatus === 'ONLINE' ? (
                <Wifi className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
              ) : deviceStatus === 'WAITING' ? (
                <Clock className="w-4 h-4 text-[#0284C7] shrink-0" aria-hidden="true" />
              ) : (
                <WifiOff className="w-4 h-4 text-[#DC2626] shrink-0" aria-hidden="true" />
              )}
            </div>
            <div>
              <p
                className={`text-[1.2rem] font-extrabold leading-tight ${
                  deviceStatus === 'ONLINE'
                    ? 'text-[#16A34A]'
                    : deviceStatus === 'WAITING'
                      ? 'text-[#0284C7]'
                      : 'text-[#DC2626]'
                }`}
              >
                {deviceStatus === 'ONLINE'
                  ? 'ONLINE'
                  : deviceStatus === 'WAITING'
                    ? 'Chờ dữ liệu'
                    : 'OFFLINE'}
              </p>
              <p className="text-[0.78rem] opacity-80 mt-1 tabular-nums truncate">
                {esp32LastUpdatedDisplay}
              </p>
            </div>
          </div>

          {/* 2. Temperature DHT22 */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.84rem] font-bold opacity-85">
              <span>Nhiệt độ DHT22</span>
              <Thermometer className="w-4 h-4 text-[#EA580C] shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[1.75rem] font-extrabold leading-tight tabular-nums text-[#C2410C] dark:text-orange-300">
                {showLiveNumbers ? `${environment.temperature.toFixed(1)}°C` : '--'}
              </p>
              <p className="text-[0.78rem] opacity-75 mt-0.5">
                {showLiveNumbers
                  ? 'Mức dễ chịu: 24–28°C'
                  : deviceStatus === 'WAITING'
                    ? 'Chờ tín hiệu DHT22'
                    : 'Đang OFFLINE'}
              </p>
            </div>
          </div>

          {/* 3. Humidity DHT22 */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.84rem] font-bold opacity-85">
              <span>Độ ẩm DHT22</span>
              <Droplets className="w-4 h-4 text-[#0284C7] shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[1.75rem] font-extrabold leading-tight tabular-nums text-[#0056B3] dark:text-sky-300">
                {showLiveNumbers ? `${environment.humidity}%` : '--'}
              </p>
              <p className="text-[0.78rem] opacity-75 mt-0.5">
                {showLiveNumbers
                  ? 'Mức dễ chịu: 45–65%'
                  : deviceStatus === 'WAITING'
                    ? 'Chờ tín hiệu DHT22'
                    : 'Đang OFFLINE'}
              </p>
            </div>
          </div>

          {/* 4. MQ-135 Signal (ADC) */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.84rem] font-bold opacity-85">
              <span>Tín hiệu MQ-135</span>
              <Activity className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[1.55rem] font-extrabold leading-tight tabular-nums">
                {showLiveNumbers ? `${mq135Adc}` : '--'}{' '}
                <span className="text-[0.82rem] font-bold opacity-75">ADC</span>
              </p>
              <p className="text-[0.76rem] opacity-75 mt-0.5">
                {showLiveNumbers ? 'Đo khí & mùi trong phòng' : 'Chưa có tín hiệu'}
              </p>
            </div>
          </div>

          {/* 5. Air Quality Rating */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.84rem] font-bold opacity-85">
              <span>Chất lượng khí</span>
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
                {showLiveNumbers ? airEval.label : 'Chờ dữ liệu'}
              </p>
              <p className="text-[0.76rem] opacity-75 mt-1">
                {showLiveNumbers
                  ? environment.hasDustSensor
                    ? `PM2.5: ${(environment.pm25 ?? 0).toFixed(1)} µg/m³`
                    : 'MQ-135 (Không gắn cảm biến PM2.5)'
                  : 'Cần thiết bị Online'}
              </p>
            </div>
          </div>

          {/* 6. Fan Status & Driver Ready Gate */}
          <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.84rem] font-bold opacity-85">
              <span>Quạt lọc khí</span>
              <Fan
                className={`w-4 h-4 shrink-0 ${
                  showLiveNumbers && fanStatus.confirmed && (fanStatus.activeLevel ?? 0) > 0
                    ? 'text-[#0D9488]'
                    : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
            </div>
            <div>
              <p className="text-[1.06rem] font-extrabold leading-tight">
                {!showLiveNumbers
                  ? '--'
                  : !fanStatus.confirmed
                    ? 'Chờ driver'
                    : fanStatus.activeLevel === 0
                      ? 'Tắt / Nghỉ'
                      : `${FAN_LEVEL_NAMES[fanStatus.activeLevel ?? 0]} (Mức ${fanStatus.activeLevel})`}
              </p>
              <p className="text-[0.76rem] opacity-75 mt-1">
                {!showLiveNumbers
                  ? 'Chờ tín hiệu'
                  : !fanStatus.confirmed
                    ? fanStatus.requestedLevel > 0
                      ? `Yêu cầu: ${fanStatus.requestedLabel}`
                      : 'Chưa xác nhận mạch quạt'
                    : `Chế độ ${fanStatus.modeLabel}`}
              </p>
            </div>
          </div>
        </div>

        {/* Lower Row: 4 Medication Trays + Next Schedule + Latest Alert */}
        <div className="mt-5 pt-5 border-t border-slate-200/80 dark:border-slate-700 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 4 Trays */}
          <div className="lg:col-span-6 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[0.94rem] font-extrabold flex items-center gap-1.5">
                <Pill className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                <span>Trạng thái 4 khay thuốc hôm nay</span>
              </span>
              <button
                type="button"
                onClick={() => onSelectView('medications')}
                className="text-[0.86rem] font-bold text-[#0056B3] dark:text-sky-300 hover:underline"
              >
                Mở Quản lý thuốc →
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {DAY_PERIODS.map((period) => {
                const trayNum = getTrayNumberForPeriod(period);
                const rep = getRepresentativeDoseForPeriod(period);
                const meta = rep ? getDispenseStateMeta(rep) : null;
                const badgeColor =
                  meta?.tone === 'green'
                    ? 'text-[#15803D] bg-[#F0FDF4] border-green-200 dark:bg-green-950/40 dark:border-green-800 dark:text-green-300'
                    : meta?.tone === 'red'
                      ? 'text-[#DC2626] bg-[#FEF2F2] border-red-200 dark:bg-red-950/40 dark:border-red-800 dark:text-red-300'
                      : meta?.tone === 'orange'
                        ? 'text-[#C2410C] bg-[#FFF7ED] border-orange-200 dark:bg-orange-950/40 dark:border-orange-800 dark:text-orange-300'
                        : meta?.tone === 'teal' || meta?.tone === 'amber'
                          ? 'text-[#B45309] bg-[#FFFBEB] border-amber-200 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                          : darkMode
                            ? 'bg-slate-800 border-slate-700 text-slate-200'
                            : 'bg-[#F8FAFC] border-slate-200 text-[#334155]';

                return (
                  <button
                    key={period}
                    type="button"
                    onClick={() => onSelectView('medications')}
                    className={`min-h-[82px] rounded-xl border p-3 text-left transition-colors hover:border-[#0D9488] ${badgeColor}`}
                  >
                    <p className="text-[0.82rem] font-extrabold">
                      Khay {trayNum} · {period}
                    </p>
                    <p className="text-[0.82rem] font-bold mt-1 leading-tight">
                      {meta?.label || 'Chưa cài'}
                    </p>
                    <p className="text-[0.76rem] opacity-80 tabular-nums mt-1">
                      {rep ? rep.time : '--:--'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Next Medication */}
          <div className={`lg:col-span-3 rounded-2xl border p-4 flex flex-col justify-between gap-2 ${mutedTileClass}`}>
            <div className="flex items-center justify-between gap-2 text-[0.84rem] font-bold opacity-85">
              <span>Cữ thuốc tiếp theo</span>
              <Clock className="w-4 h-4 text-[#0056B3] shrink-0" aria-hidden="true" />
            </div>
            {nextDose ? (
              <div>
                <p className="text-[1.15rem] font-extrabold tabular-nums text-[#0056B3] dark:text-sky-300">
                  {nextDose.time} · Khay {nextDose.trayNumber} ({nextDose.period})
                </p>
                <p className="text-[0.88rem] font-bold truncate mt-0.5">
                  {nextDose.medicineName} ({nextDose.quantity || '1 viên'})
                </p>
                {nextDose.preMealNote && (
                  <p className="text-[0.78rem] text-[#B45309] dark:text-amber-300 truncate mt-0.5">
                    {nextDose.preMealNote}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[0.94rem] font-bold text-[#16A34A] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Đã xác nhận đủ các cữ hôm nay</span>
              </p>
            )}
          </div>

          {/* Latest Alert */}
          <button
            type="button"
            onClick={() => onSelectView('alerts')}
            className={`lg:col-span-3 rounded-2xl border p-4 text-left flex flex-col justify-between gap-2 hover:border-[#0D9488] transition-colors ${
              latestAlert && latestAlert.status !== 'resolved'
                ? latestAlert.severity === 'critical'
                  ? 'bg-[#FEF2F2] border-red-300 text-[#991B1B] dark:bg-red-950/40 dark:border-red-800 dark:text-red-200'
                  : 'bg-[#FFFBEB] border-amber-300 text-[#92400E] dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200'
                : mutedTileClass
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[0.84rem] font-bold opacity-85">
              <span>Cảnh báo mới nhất</span>
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            </div>
            {latestAlert ? (
              <div>
                <p className="text-[0.92rem] font-extrabold leading-snug truncate">
                  {latestAlert.categoryLabel}: {latestAlert.title}
                </p>
                <p className="text-[0.78rem] opacity-85 mt-1 truncate">
                  {latestAlert.timestamp} · {latestAlert.status === 'resolved' ? 'Đã xử lý' : latestAlert.status === 'acknowledged' ? 'Đã xem' : 'Chưa xử lý'}
                </p>
              </div>
            ) : (
              <p className="text-[0.88rem] font-semibold opacity-80">
                Hiện chưa có cảnh báo mới.
              </p>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
