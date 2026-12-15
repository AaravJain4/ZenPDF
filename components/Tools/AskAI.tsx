import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { FileUpload } from '../UI/FileUpload';
import { MarkdownText } from '../UI/MarkdownText';
import { PDFFile } from '../../types';
import {
  CHAT_MODELS,
  ChatModelId,
  ChatTurn,
  IndexProgress,
  IndexedDocument,
  RetrievedSource,
  askDocument,
  getPreferredModel,
  getStoredApiKey,
  indexPdf,
  isAbortError,
  saveApiKey,
  savePreferredModel,
} from '../../services/ragService';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: RetrievedSource[];
  isError?: boolean;
}

type IndexingState = IndexProgress & { active: boolean };

const IDLE_PROGRESS: IndexingState = {
  active: false,
  stage: 'extract',
  percent: 0,
  message: '',
};

const SUGGESTIONS = [
  'Summarize this document in 5 bullet points.',
  'What are the key facts, names, and dates?',
  'What are the main conclusions or action items?',
  'Explain the most important section in simple terms.',
];

export const AskAI: React.FC = () => {
  const [apiKey, setApiKey] = useState<string>(() => getStoredApiKey());
  const [keyDraft, setKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [showKeyPanel, setShowKeyPanel] = useState(() => !getStoredApiKey());

  const [file, setFile] = useState<PDFFile | null>(null);
  const [document, setDocument] = useState<IndexedDocument | null>(null);
  const [indexing, setIndexing] = useState<IndexingState>(IDLE_PROGRESS);
  const [error, setError] = useState('');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState<ChatModelId>(() => getPreferredModel());
  const [openSource, setOpenSource] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, busy]);

  const hasKey = apiKey.trim().length > 0;
  const isIndexing = indexing.active;

  const documentMeta = useMemo(() => {
    if (!document) return '';
    const parts = [
      `${document.pageCount} ${document.pageCount === 1 ? 'page' : 'pages'}`,
      `${document.chunks.length} ${document.chunks.length === 1 ? 'passage' : 'passages'}`,
    ];
    return parts.join(' · ');
  }, [document]);

  const saveKey = () => {
    const next = keyDraft.trim();
    if (!next) return;
    saveApiKey(next);
    setApiKey(next);
    setKeyDraft('');
    setShowKey(false);
    setShowKeyPanel(false);
    setError('');
  };

  const stopCurrentWork = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setIndexing(IDLE_PROGRESS);
  };

  const startIndexing = async (pdfFile: File, key: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setDocument(null);
    setMessages([]);
    setError('');
    setOpenSource(null);
    setIndexing({ active: true, stage: 'extract', percent: 0, message: 'Opening PDF…' });

    try {
      const indexed = await indexPdf(pdfFile, key, {
        signal: controller.signal,
        onProgress: (progress) => setIndexing({ active: true, ...progress }),
      });

      if (controller.signal.aborted) return;

      setDocument(indexed);
      setFile((current) =>
        current ? { ...current, pageCount: indexed.pageCount, name: indexed.name } : current,
      );
      setIndexing({ active: false, stage: 'embed', percent: 100, message: 'Ready.' });
    } catch (err) {
      if (isAbortError(err)) return;
      setError(err instanceof Error ? err.message : 'Could not index this PDF.');
      setIndexing(IDLE_PROGRESS);
    }
  };

  const handleFilesSelected = (files: File[]) => {
    if (!hasKey) {
      setShowKeyPanel(true);
      return;
    }

    const selected = files.find(
      (candidate) => candidate.type === 'application/pdf' || /\.pdf$/i.test(candidate.name),
    );
    if (!selected) {
      setError('Please choose a PDF file.');
      return;
    }

    setFile({
      id: uuidv4(),
      file: selected,
      name: selected.name,
      size: selected.size,
    });

    void startIndexing(selected, apiKey);
  };

  const resetDocument = () => {
    stopCurrentWork();
    setFile(null);
    setDocument(null);
    setMessages([]);
    setError('');
    setOpenSource(null);
    setDraft('');
  };

  const startNewChat = () => {
    abortRef.current?.abort();
    setBusy(false);
    setMessages([]);
    setOpenSource(null);
    setDraft('');
  };

  const handleReplaceInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;

    resetDocument();
    setFile({
      id: uuidv4(),
      file: selected,
      name: selected.name,
      size: selected.size,
    });
    void startIndexing(selected, apiKey);
  };

  const handleModelChange = (value: string) => {
    const next = value as ChatModelId;
    setModel(next);
    savePreferredModel(next);
  };

  const handleAsk = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || !document || busyRef.current || !hasKey) return;

    busyRef.current = true;

    const userMessage: ChatMessage = {
      id: uuidv4(),
      role: 'user',
      content: trimmed,
    };

    const history: ChatTurn[] = messages
      .filter((message) => !message.isError)
      .map((message) => ({ role: message.role, content: message.content }));

    setMessages((current) => [...current, userMessage]);
    setDraft('');
    setBusy(true);
    setOpenSource(null);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await askDocument({
        apiKey,
        model,
        document,
        question: trimmed,
        history,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      setMessages((current) => [
        ...current,
        {
          id: uuidv4(),
          role: 'assistant',
          content: result.answer,
          sources: result.sources,
        },
      ]);
    } catch (err) {
      if (isAbortError(err)) return;
      const message =
        err instanceof Error ? err.message : 'Something went wrong while asking Gemini.';
      setMessages((current) => [
        ...current,
        {
          id: uuidv4(),
          role: 'assistant',
          content: message,
          isError: true,
        },
      ]);
    } finally {
      busyRef.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void handleAsk(draft);
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleAsk(draft);
    }
  };

  const copyAnswer = async (message: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      setTimeout(() => setCopiedId((current) => (current === message.id ? null : current)), 1500);
    } catch {
      // Clipboard access can be denied; ignore.
    }
  };

  const currentKeyPreview = useMemo(() => {
    if (!hasKey) return '';
    return apiKey.length > 8 ? `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}` : '••••••••';
  }, [apiKey, hasKey]);

  return (
    <div className="max-w-5xl mx-auto py-10 px-4">
      <div className="mb-6">
        <Link
          to="/"
          className="text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
        >
          ← Back to Dashboard
        </Link>

        <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              Ask AI
              <span className="rounded-md bg-fuchsia-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fuchsia-700 dark:bg-fuchsia-900/40 dark:text-fuchsia-300">
                RAG
              </span>
            </h1>
            <p className="mt-1 text-slate-500 dark:text-slate-400">
              Chat with your PDF and get answers that cite the pages they came from.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-900/20 dark:text-emerald-300">
              <Sparkles size={13} />
              Gemini free tier
            </span>
            {hasKey && (
              <button
                type="button"
                onClick={() => {
                  setShowKeyPanel((current) => !current);
                  setKeyDraft('');
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white"
                title="Change the Gemini API key"
              >
                <KeyRound size={13} />
                API key
              </button>
            )}
          </div>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {(showKeyPanel || !hasKey) && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-blue-50 p-2.5 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300">
                  <KeyRound size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-bold text-slate-900 dark:text-white">Connect Google AI Studio</h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Ask AI uses Gemini's free tier. Create a key in{' '}
                    <a
                      href="https://aistudio.google.com/api-keys"
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Google AI Studio
                      <ExternalLink size={12} />
                    </a>{' '}
                    and paste it below.
                  </p>

                  {hasKey && (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      Currently using <span className="font-mono">{currentKeyPreview}</span>. Paste a
                      new key to replace it.
                    </p>
                  )}

                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      saveKey();
                    }}
                    className="mt-4 flex flex-col gap-2 sm:flex-row"
                  >
                    <div className="relative flex-1">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={keyDraft}
                        onChange={(event) => setKeyDraft(event.target.value)}
                        placeholder="Paste your Gemini API key"
                        autoComplete="off"
                        spellCheck={false}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 pr-10 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((current) => !current)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      >
                        {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={!keyDraft.trim()}
                      className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Save key
                    </button>
                  </form>

                  <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-500" />
                    Your key is stored only in this browser and is sent directly to Google. It never
                    touches a ZenPDF server.
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mb-6 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200">
        <AlertCircle size={15} className="mt-0.5 shrink-0" />
        <p>
          <strong>Privacy:</strong> your PDF is parsed in your browser. Only your question and the
          matching excerpts are sent to Google Gemini. On the free tier, Google may use that data to
          improve its products. Avoid sensitive documents you would not share with a third party.
        </p>
      </div>

      {!hasKey ? null : !file ? (
        <>
          <FileUpload
            onFilesSelected={handleFilesSelected}
            accept=".pdf,application/pdf"
            label="Drop a PDF to start asking questions"
            hint="Your PDF is parsed in this browser. Only your question and the matching passages are sent to Google Gemini."
          />
          <p className="mt-3 text-center text-xs text-slate-400 dark:text-slate-500">
            The free tier is generous but rate-limited — indexing a long document can take a minute.
          </p>
        </>
      ) : (
        <div className="space-y-4">
          {/* Document toolbar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <div className="rounded-xl bg-rose-50 p-2.5 text-rose-500 dark:bg-rose-900/20 dark:text-rose-400">
                  <FileText size={20} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {file.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isIndexing ? indexing.message : documentMeta || `${(file.size / 1024 / 1024).toFixed(2)} MB`}
                    {document?.truncated && !isIndexing && (
                      <span className="ml-1 text-amber-600 dark:text-amber-400">
                        · only the first {document.chunks.length} passages were indexed
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={model}
                  onChange={(event) => handleModelChange(event.target.value)}
                  disabled={isIndexing || busy}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none transition-colors focus:border-blue-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  title="Gemini model used to answer questions"
                >
                  {CHAT_MODELS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label} — {option.hint}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={startNewChat}
                  disabled={messages.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <MessageSquarePlus size={14} />
                  New chat
                </button>

                <button
                  type="button"
                  onClick={() => replaceInputRef.current?.click()}
                  disabled={isIndexing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RefreshCw size={14} />
                  Replace
                </button>

                <button
                  type="button"
                  onClick={resetDocument}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-900/20"
                >
                  <X size={14} />
                  Remove
                </button>

                <input
                  ref={replaceInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={handleReplaceInput}
                />
              </div>
            </div>

            {isIndexing && (
              <div className="mt-4">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <motion.div
                    className="h-full rounded-full bg-blue-500"
                    animate={{ width: `${Math.max(indexing.percent, 2)}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-900/20 dark:text-rose-300">
              <div className="flex items-start gap-2">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="font-semibold">Could not index this PDF</p>
                  <p className="mt-1 text-rose-600 dark:text-rose-300">{error}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void startIndexing(file.file, apiKey)}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      Try again
                    </button>
                    <button
                      type="button"
                      onClick={resetDocument}
                      className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-900/30"
                    >
                      Choose another PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowKeyPanel(true)}
                      className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-900/30"
                    >
                      Check API key
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Chat */}
          {document && (
            <div className="flex h-[620px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
                {messages.length === 0 && (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <div className="mb-4 rounded-2xl bg-gradient-to-br from-fuchsia-100 to-blue-100 p-4 text-fuchsia-600 dark:from-fuchsia-900/30 dark:to-blue-900/30 dark:text-fuchsia-300">
                      <Sparkles size={28} />
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                      Ask anything about this PDF
                    </h2>
                    <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
                      Answers are generated from the {document.chunks.length} passages indexed from
                      this document, with page citations.
                    </p>

                    <div className="mt-6 grid w-full max-w-2xl gap-2 sm:grid-cols-2">
                      {SUGGESTIONS.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => void handleAsk(suggestion)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-left text-sm font-medium text-slate-700 transition-all hover:border-blue-300 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-900/20"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message) => (
                  <div key={message.id}>
                    {message.role === 'user' ? (
                      <div className="flex justify-end">
                        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-blue-600 px-4 py-2.5 text-sm leading-relaxed text-white shadow-sm">
                          {message.content}
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-3">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            message.isError
                              ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400'
                              : 'bg-gradient-to-br from-fuchsia-100 to-blue-100 text-fuchsia-600 dark:from-fuchsia-900/30 dark:to-blue-900/30 dark:text-fuchsia-300'
                          }`}
                        >
                          {message.isError ? <AlertCircle size={16} /> : <Sparkles size={16} />}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div
                            className={`rounded-2xl rounded-tl-md border px-4 py-3 text-sm ${
                              message.isError
                                ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-900/20 dark:text-rose-300'
                                : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700/60 dark:bg-slate-800/60 dark:text-slate-200'
                            }`}
                          >
                            {message.isError ? (
                              <p className="leading-relaxed">{message.content}</p>
                            ) : (
                              <MarkdownText text={message.content} />
                            )}
                          </div>

                          {!message.isError && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              {message.sources && message.sources.length > 0 && (
                                <>
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                    <BookOpen size={12} />
                                    Sources
                                  </span>
                                  {message.sources.map((source) => {
                                    const sourceKey = `${message.id}-${source.index}`;
                                    const isOpen = openSource === sourceKey;
                                    return (
                                      <button
                                        key={sourceKey}
                                        type="button"
                                        onClick={() => setOpenSource(isOpen ? null : sourceKey)}
                                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                                          isOpen
                                            ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-300'
                                            : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                                        }`}
                                        title="Show the matching excerpt"
                                      >
                                        [{source.index}] Page {source.page}
                                        <span className="font-normal text-slate-400 dark:text-slate-500">
                                          {Math.round(Math.min(Math.max(source.score, 0), 1) * 100)}%
                                        </span>
                                        {isOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                                      </button>
                                    );
                                  })}
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => void copyAnswer(message)}
                                className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200"
                              >
                                {copiedId === message.id ? <Check size={12} /> : <Copy size={12} />}
                                {copiedId === message.id ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          )}

                          {message.sources?.map((source) => {
                            const sourceKey = `${message.id}-${source.index}`;
                            if (openSource !== sourceKey) return null;
                            return (
                              <motion.div
                                key={sourceKey}
                                initial={{ opacity: 0, y: -4 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="mt-2 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                <p className="mb-1 font-semibold text-slate-700 dark:text-slate-200">
                                  Excerpt [{source.index}] · Page {source.page}
                                </p>
                                <p className="whitespace-pre-wrap">{source.text}</p>
                              </motion.div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {busy && (
                  <div className="flex gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-100 to-blue-100 text-fuchsia-600 dark:from-fuchsia-900/30 dark:to-blue-900/30 dark:text-fuchsia-300">
                      <Sparkles size={16} />
                    </div>
                    <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-md border border-slate-200 bg-slate-50 px-4 py-3.5 dark:border-slate-700/60 dark:bg-slate-800/60">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.2s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.1s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" />
                      <span className="ml-1 text-xs font-medium text-slate-400">
                        Searching the document…
                      </span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              <form
                onSubmit={handleSubmit}
                className="border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-end gap-2">
                  <textarea
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    rows={2}
                    placeholder="Ask a question about this PDF…"
                    className="min-h-[52px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim() || busy || isIndexing}
                    className="inline-flex h-[52px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-lg shadow-blue-500/20 transition-all hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busy ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </div>
                <p className="mt-2 text-center text-[11px] text-slate-400 dark:text-slate-500">
                  Enter to send · Shift+Enter for a new line · Answers can be wrong — check the cited
                  pages.
                </p>
              </form>
            </div>
          )}

          {!document && !isIndexing && !error && (
            <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              <Loader2 className="mr-2 animate-spin" size={16} />
              Preparing document…
            </div>
          )}
        </div>
      )}
    </div>
  );
};
