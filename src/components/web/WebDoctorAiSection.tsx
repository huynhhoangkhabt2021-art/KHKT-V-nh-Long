import {
  Info,
  Mic,
  MicOff,
  Send,
  Stethoscope,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { askDoctorAi } from '../../services/smartHealthClient';
import type {
  AutoPurifierStatus,
  DeviceConnectionStatus,
  EnvironmentReading,
  MedicationDose,
} from '../../types/health';
import {
  speakVietnamese,
  startVietnameseListening,
  stopSpeaking,
  type SpeechRecognitionHandle,
} from '../../utils/speech';

interface WebDoctorAiSectionProps {
  darkMode: boolean;
  deviceStatus: DeviceConnectionStatus;
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  doses: MedicationDose[];
}

type TopicFilter = 'all' | 'sensors' | 'medication' | 'symptoms';

const TOPIC_QUESTIONS: Array<{
  id: string;
  topic: Exclude<TopicFilter, 'all'>;
  categoryLabel: string;
  question: string;
  summary: string;
}> = [
  {
    id: 'q-sensors',
    topic: 'sensors',
    categoryLabel: 'Giải thích chỉ số môi trường',
    question:
      'Giải thích giúp tui chỉ số DHT22 và MQ-135 (ADC) hiện tại có ý nghĩa gì, quạt 3 mức hoạt động ra sao?',
    summary: 'Hiểu đúng nhiệt độ, độ ẩm, tín hiệu khí MQ-135 và quạt lọc.',
  },
  {
    id: 'q-med-usage',
    topic: 'medication',
    categoryLabel: 'Hướng dẫn dùng thiết bị',
    question:
      'Hướng dẫn tui cách dùng 4 khay thuốc và phân biệt Đã phát với Đã xác nhận uống?',
    summary: 'Quy trình đẩy khay Servo, cảm biến hồng ngoại và xác nhận uống.',
  },
  {
    id: 'q-bp-dizzy',
    topic: 'symptoms',
    categoryLabel: 'Tham khảo sức khỏe',
    question:
      'Tui cảm thấy hơi mệt, chóng mặt, có bệnh nền huyết áp cao thì cần xử trí bước đầu thế nào?',
    summary: 'Hướng dẫn nghỉ ngơi an toàn, theo dõi và dấu hiệu cần gọi 115.',
  },
];

const FILTERS: Array<{ id: TopicFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'sensors', label: 'Cảm biến & Quạt' },
  { id: 'medication', label: 'Hướng dẫn thiết bị' },
  { id: 'symptoms', label: 'Chăm sóc sức khỏe' },
];

export function WebDoctorAiSection({
  darkMode,
  deviceStatus,
  environment,
  purifier,
  doses,
}: WebDoctorAiSectionProps) {
  const [filter, setFilter] = useState<TopicFilter>('all');
  const [question, setQuestion] = useState('');
  const [lastAsked, setLastAsked] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingAnswer, setSpeakingAnswer] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionHandle | null>(null);

  const visibleQuestions =
    filter === 'all'
      ? TOPIC_QUESTIONS
      : TOPIC_QUESTIONS.filter((item) => item.topic === filter);

  const askAssistant = async (textToAsk: string) => {
    const clean = textToAsk.trim();
    if (!clean || loading) return;
    setVoiceError(null);
    setLastAsked(clean);
    setLoading(true);
    stopSpeaking();
    setSpeakingAnswer(false);

    try {
      const reply = await askDoctorAi(clean, {
        dataMode: 'REAL',
        hasLiveData: deviceStatus !== 'WAITING',
        isEsp32Online: deviceStatus === 'ONLINE',
        environment,
        purifier,
        doses,
      });
      setAnswer(reply);
      setQuestion('');
      speakVietnamese(reply, {
        onStart: () => setSpeakingAnswer(true),
        onEnd: () => setSpeakingAnswer(false),
      });
    } catch {
      setAnswer(
        'Hiện chưa kết nối được với Trợ lý sức khỏe. Nếu cần hỗ trợ khẩn cấp, xin bấm nút Cấp cứu SOS.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleToggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    setVoiceError(null);
    stopSpeaking();
    setSpeakingAnswer(false);
    setListening(true);

    const handle = startVietnameseListening({
      onResult: (transcript) => {
        setQuestion(transcript);
        setListening(false);
        void askAssistant(transcript);
      },
      onError: (msg) => {
        setVoiceError(msg);
        setListening(false);
      },
      onEnd: () => {
        setListening(false);
      },
    });

    if (!handle) {
      setListening(false);
    } else {
      recognitionRef.current = handle;
    }
  };

  const handleReplayAnswer = () => {
    if (!answer) return;
    if (speakingAnswer) {
      stopSpeaking();
      setSpeakingAnswer(false);
    } else {
      speakVietnamese(answer, {
        onStart: () => setSpeakingAnswer(true),
        onEnd: () => setSpeakingAnswer(false),
      });
    }
  };

  const cardSurface = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200 text-[#0F172A]';

  return (
    <section
      id="tro-ly-suc-khoe"
      aria-label="Trợ lý sức khỏe gia đình"
      className={`rounded-[24px] border p-6 sm:p-8 transition-colors ${
        darkMode
          ? 'bg-slate-900/60 border-slate-800 text-white'
          : 'bg-[#F0FDFA]/80 border-teal-100 text-[#0F172A]'
      }`}
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[0.9rem] font-bold text-[#0D9488]">
              Trợ lý sức khỏe · Giải thích chỉ số cảm biến &amp; Hướng dẫn sử dụng thiết bị
            </p>
            <h2
              className="text-[1.65rem] sm:text-[1.85rem] font-extrabold tracking-tight"
              style={{ textWrap: 'balance' }}
            >
              Trợ lý sức khỏe (Giọng nói &amp; Văn bản)
            </h2>
            <p
              className={`mt-2 inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[0.9rem] font-semibold ${
                darkMode
                  ? 'bg-amber-950/40 border-amber-700/60 text-amber-200'
                  : 'bg-[#FFFBEB] border-amber-200 text-[#92400E]'
              }`}
            >
              <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>Thông tin chỉ mang tính chất tham khảo.</strong> Trợ lý sức khỏe KHÔNG chẩn đoán bệnh và KHÔNG thay đổi liều lượng thuốc.
              </span>
            </p>
          </div>

          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-[0.9rem] font-bold transition-colors whitespace-nowrap ${
                  filter === item.id
                    ? 'bg-[#0D9488] text-white shadow-sm'
                    : darkMode
                      ? 'bg-slate-800 text-slate-200 border border-slate-700 hover:border-[#0D9488]'
                      : 'bg-white text-[#334155] border border-slate-200 hover:border-[#0D9488]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {visibleQuestions.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void askAssistant(item.question)}
              disabled={loading}
              className={`text-left rounded-[20px] p-5 border hover:border-[#0D9488] shadow-sm transition-colors flex flex-col justify-between gap-3 group ${cardSurface}`}
            >
              <div>
                <p className="text-[0.85rem] font-bold text-[#0D9488]">
                  {item.categoryLabel}
                </p>
                <h3 className="text-[1.06rem] font-extrabold mt-1 group-hover:text-[#0D9488] leading-snug">
                  {item.question}
                </h3>
                <p
                  className={`text-[0.9rem] mt-1.5 ${
                    darkMode ? 'text-slate-300' : 'text-[#475569]'
                  }`}
                >
                  {item.summary}
                </p>
              </div>
              <span className="text-[0.9rem] font-bold text-[#0056B3] dark:text-sky-300">
                Chạm để hỏi ngay →
              </span>
            </button>
          ))}
        </div>

        <div className={`rounded-[24px] p-6 border shadow-sm flex flex-col gap-4 ${cardSurface}`}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <button
              type="button"
              onClick={handleToggleMic}
              className={`lg:col-span-4 min-h-[56px] rounded-2xl px-5 py-3 text-white font-extrabold text-[1rem] flex items-center justify-center gap-2.5 shadow-sm transition-colors ${
                listening
                  ? 'bg-[#DC2626]'
                  : 'bg-[#0D9488] hover:bg-[#0F766E]'
              }`}
            >
              {listening ? (
                <>
                  <MicOff className="w-6 h-6 shrink-0" aria-hidden="true" />
                  <span>Đang nghe... Bấm để dừng</span>
                </>
              ) : (
                <>
                  <Mic className="w-6 h-6 shrink-0" aria-hidden="true" />
                  <span>Hỏi Trợ lý bằng giọng nói</span>
                </>
              )}
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void askAssistant(question);
              }}
              className="lg:col-span-8 flex items-stretch gap-3"
            >
              <label htmlFor="web-assistant-input" className="sr-only">
                Nhập câu hỏi cho Trợ lý sức khỏe
              </label>
              <input
                id="web-assistant-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Hỏi về chỉ số DHT22/MQ-135, cách dùng khay thuốc hoặc chăm sóc sức khỏe..."
                className={`flex-1 min-w-0 min-h-[56px] rounded-2xl border px-4 text-[1rem] focus:outline-none focus:ring-4 focus:ring-[#0D9488]/25 focus:border-[#0D9488] ${
                  darkMode
                    ? 'bg-slate-800 border-slate-600 text-white placeholder:text-slate-400'
                    : 'bg-[#F8FAFC] border-slate-300 text-[#0F172A] placeholder:text-slate-500'
                }`}
              />
              <button
                type="submit"
                disabled={loading || !question.trim()}
                className="min-h-[56px] px-6 rounded-2xl bg-[#0056B3] hover:bg-[#0284C7] disabled:bg-slate-400 text-white font-bold text-[1rem] flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <Send className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Gửi câu hỏi</span>
              </button>
            </form>
          </div>

          {voiceError && (
            <p className="rounded-xl bg-[#FFFBEB] text-[#B45309] px-4 py-2.5 text-[0.92rem] font-medium">
              {voiceError}
            </p>
          )}

          {(loading || answer) && (
            <div
              className={`rounded-2xl border p-5 flex flex-col gap-3 ${
                darkMode
                  ? 'bg-slate-800 border-teal-700'
                  : 'bg-[#F0FDFA] border-[#0D9488]/25'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[#0D9488] font-bold text-[0.98rem]">
                  <Stethoscope className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>
                    {lastAsked ? `Câu hỏi: "${lastAsked}"` : 'Giải đáp từ Trợ lý sức khỏe'}
                  </span>
                </div>
                {answer && !loading && (
                  <button
                    type="button"
                    onClick={handleReplayAnswer}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-[0.9rem] flex items-center gap-2 whitespace-nowrap"
                  >
                    {speakingAnswer ? (
                      <>
                        <VolumeX className="w-5 h-5 shrink-0" aria-hidden="true" />
                        <span>Dừng đọc</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                        <span>Đọc to lời khuyên</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {loading ? (
                <p className="text-[1.05rem] font-bold text-[#0056B3] dark:text-sky-300">
                  Trợ lý sức khỏe đang tổng hợp thông tin an toàn và dễ hiểu...
                </p>
              ) : (
                <>
                  <p className="text-[1.06rem] leading-relaxed font-medium whitespace-pre-line">
                    {answer}
                  </p>
                  <p
                    className={`text-[0.86rem] font-semibold pt-2 border-t flex items-center gap-1.5 ${
                      darkMode
                        ? 'border-teal-800/70 text-amber-300'
                        : 'border-[#0D9488]/20 text-[#92400E]'
                    }`}
                  >
                    <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Thông tin chỉ mang tính chất tham khảo — không thay thế chẩn đoán hay đơn thuốc bác sĩ.
                    </span>
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
