import {
  Activity,
  BellRing,
  Download,
  Fan,
  FileText,
  Filter,
  Pill,
  Printer,
} from 'lucide-react';
import { useState } from 'react';
import type {
  ActivityEventType,
  ActivityHistoryEntry,
  DataMode,
} from '../../types/health';
import {
  buildActivityCsvReport,
  filterActivityHistory,
} from '../../utils/telemetryModeLogic';

interface WebActivityHistorySectionProps {
  darkMode: boolean;
  dataMode: DataMode;
  entries: ActivityHistoryEntry[];
}

export function WebActivityHistorySection({
  darkMode,
  dataMode,
  entries,
}: WebActivityHistorySectionProps) {
  const [dateFilter, setDateFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<ActivityEventType | 'all'>('all');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const uniqueDates = Array.from(new Set(entries.map((e) => e.dateKey))).sort((a, b) =>
    b.localeCompare(a)
  );

  const filtered = filterActivityHistory(entries, {
    dateKey: dateFilter,
    type: typeFilter,
    mode: dataMode,
  });

  const handleExportCsv = () => {
    const csvContent = buildActivityCsvReport(filtered);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `smart-healthcare-history-${dataMode.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportNotice(
      `Đã xuất báo cáo CSV (${filtered.length} dòng dữ liệu chế độ ${dataMode}) thành công.`
    );
  };

  const handlePrint = () => {
    window.print();
  };

  const cardSurface = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200 text-[#0F172A]';
  const inputSurface = darkMode
    ? 'bg-slate-800 border-slate-600 text-white'
    : 'bg-[#F8FAFC] border-slate-300 text-[#0F172A]';

  const getTypeIcon = (type: ActivityEventType) => {
    switch (type) {
      case 'dispense':
        return Pill;
      case 'fan':
        return Fan;
      case 'alert':
        return BellRing;
      case 'environment':
      default:
        return Activity;
    }
  };

  return (
    <section
      id="lich-su-hoat-dong"
      aria-label="Lịch sử hoạt động & Xuất báo cáo"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.9rem] font-bold text-[#0D9488] flex items-center gap-1.5">
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Nhật ký Môi trường · Cấp phát thuốc · Tốc độ quạt · Cảnh báo ({dataMode})
            </span>
          </p>
          <h2 className="text-[1.85rem] font-extrabold tracking-tight">
            Lịch Sử Hoạt Động ({filtered.length} bản ghi)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 text-white font-bold text-[0.9rem] flex items-center gap-2 whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Xuất báo cáo CSV</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className={`min-h-[44px] px-4 py-2 rounded-xl border font-bold text-[0.9rem] flex items-center gap-2 whitespace-nowrap ${
              darkMode
                ? 'bg-slate-800 border-slate-600 text-slate-100 hover:bg-slate-700'
                : 'bg-white border-slate-300 text-[#0F172A] hover:bg-slate-100'
            }`}
          >
            <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>In báo cáo</span>
          </button>
        </div>
      </div>

      {exportNotice && (
        <div
          role="status"
          className="rounded-2xl bg-[#F0FDF4] border border-green-300 px-4 py-3 text-[0.92rem] font-bold text-[#15803D]"
        >
          {exportNotice}
        </div>
      )}

      {/* Filter Bar */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center gap-3 print:hidden ${cardSurface}`}>
        <div className="flex items-center gap-1.5 text-[0.88rem] font-bold opacity-80">
          <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Bộ lọc lịch sử:</span>
        </div>

        <select
          aria-label="Lọc theo ngày"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className={`min-h-[42px] rounded-xl border px-3 text-[0.88rem] font-bold ${inputSurface}`}
        >
          <option value="all">Tất cả các ngày</option>
          {uniqueDates.map((d) => (
            <option key={d} value={d}>
              Ngày {d}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo loại sự kiện"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as ActivityEventType | 'all')}
          className={`min-h-[42px] rounded-xl border px-3 text-[0.88rem] font-bold ${inputSurface}`}
        >
          <option value="all">Tất cả loại sự kiện</option>
          <option value="environment">Dữ liệu môi trường</option>
          <option value="dispense">Cấp phát &amp; Uống thuốc</option>
          <option value="fan">Thay đổi tốc độ quạt</option>
          <option value="alert">Cảnh báo hệ thống</option>
        </select>
      </div>

      {/* History Table */}
      <div className={`rounded-[22px] border shadow-sm overflow-hidden ${cardSurface}`}>
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-[0.98rem] font-semibold opacity-75">
            Chưa có bản ghi lịch sử nào trong chế độ {dataMode} theo bộ lọc đã chọn.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[0.9rem]">
              <thead>
                <tr
                  className={`border-b text-[0.8rem] uppercase tracking-wide ${
                    darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-300'
                      : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                  }`}
                >
                  <th className="py-3.5 px-4 font-extrabold">Thời gian</th>
                  <th className="py-3.5 px-4 font-extrabold">Loại sự kiện</th>
                  <th className="py-3.5 px-4 font-extrabold">Tóm tắt</th>
                  <th className="py-3.5 px-4 font-extrabold">Chi tiết</th>
                  <th className="py-3.5 px-4 font-extrabold">Thiết bị / Nguồn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {filtered.map((entry) => {
                  const Icon = getTypeIcon(entry.type);
                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap tabular-nums font-bold">
                        <div>{entry.timestamp}</div>
                        <div className="text-[0.76rem] opacity-70">{entry.dateKey}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-extrabold text-[#0D9488]">
                          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{entry.typeLabel}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-bold">{entry.summary}</td>
                      <td className="py-3.5 px-4 opacity-90">{entry.details}</td>
                      <td className="py-3.5 px-4 text-[0.8rem] font-mono opacity-75 whitespace-nowrap">
                        <div>{entry.device_id}</div>
                        <div>{entry.source}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
