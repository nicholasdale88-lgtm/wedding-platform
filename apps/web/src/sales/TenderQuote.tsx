import { checkQuoteLink, MAX_QUOTE_UPLOAD, type InclusionAnswer } from '@wp/shared';
import { amountOf } from './FeeProposal';
import { useState } from 'react';
import type { QuoteBody } from '../lib/api';

/**
 * The vendor's quote (send-20, build-specs-05 Job 36): one short screen, the same on a signed-in lead and on the
 * no-login reply page. Price (required), the couple's ticked items (Yes, No or Extra cost, with an optional amount),
 * a short "What's included", Upload your quote OR Paste a link (one only), a Note, and one Send quote. Message and
 * Decline stay quieter; "Unavailable on this date" declines with that reason.
 */
const INK = '#33402f';
const SOFT = '#5b6a52';
const COMMON = ['drive.google.com', 'docs.google.com', 'www.dropbox.com', 'dropbox.com', 'onedrive.live.com'];
const field = 'min-h-[44px] px-3 rounded-[10px] border border-[#c6b794] bg-white text-[15px] w-full min-w-0';
const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export type QuoteStart = { amount: number; includes: string; note: string; inclusions: Record<string, InclusionAnswer>; file: string; link: string; accepted: boolean };

export function TenderQuoteForm({
  asked,
  start,
  onSave,
  onUpload,
  fileUrl,
  onDecline,
  onUnavailable,
  date,
}: {
  asked: { id: string; label: string }[];
  start: QuoteStart;
  onSave: (b: QuoteBody) => Promise<unknown>;
  onUpload: (f: File) => Promise<unknown>;
  fileUrl: string;
  onDecline: () => Promise<unknown>;
  onUnavailable?: () => Promise<unknown>;
  date?: string;
}) {
  const [price, setPrice] = useState(start.amount ? String(start.amount) : '');
  // The price broken into items (send-24 item 6), optional: each item what it is and what it costs, adding up to the
  // price. Sent as the first lines of "What's included", so the couple sees the breakdown with the total.
  const [items, setItems] = useState<{ what: string; amount: string }[]>([]);
  const itemProblem = (x: { amount: string }) => {
    const a = amountOf(x.amount);
    return a && !a.ok ? a.why : '';
  };
  const itemsTotal = items.reduce((n, x) => n + (amountOf(x.amount)?.ok ? (amountOf(x.amount) as { n: number }).n : 0), 0);
  const [answers, setAnswers] = useState<Record<string, InclusionAnswer>>(start.inclusions);
  const [includes, setIncludes] = useState(start.includes);
  const [note, setNote] = useState(start.note);
  const [mode, setMode] = useState<'' | 'file' | 'link'>(start.file ? 'file' : start.link ? 'link' : '');
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState(start.link);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState('');
  const [done, setDone] = useState('');
  const locked = start.accepted;
  const linkOk = link.trim() ? checkQuoteLink(link) : null;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setSay('');
    setDone('');
    try {
      await fn();
      setDone(ok);
    } catch (e) {
      setSay((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      const used = items.filter((x) => x.what.trim() || x.amount.trim());
      const wrongItem = used.find((x) => itemProblem(x) || !x.what.trim() || !amountOf(x.amount));
      if (wrongItem) throw new Error(!wrongItem.what.trim() ? 'Say what each item is.' : itemProblem(wrongItem) || 'Add a price to each item.');
      const typed = amountOf(price);
      if (!used.length && typed && !typed.ok) throw new Error(typed.why);
      const amount = used.length ? itemsTotal : typed && typed.ok ? typed.n : 0;
      if (!amount) throw new Error('Add your price.');
      const breakdown = used.map((x) => `${x.what.trim()}: $${(amountOf(x.amount) as { n: number }).n.toLocaleString('en-AU')}`).join('\n');
      const includesOut = breakdown ? [breakdown, includes.trim()].filter(Boolean).join('\n') : includes;
      if (mode === 'link' && linkOk && !linkOk.ok) throw new Error(linkOk.why);
      if (mode === 'link' && linkOk?.ok && !COMMON.includes(linkOk.host) && !window.confirm(`This isn’t a well-known file site. The couple will see ${linkOk.host} before they open it.`)) throw new Error('Not sent.');
      if (file) {
        if (file.size > MAX_QUOTE_UPLOAD) throw new Error('That file is over 10 MB. Try a smaller one.');
        await onUpload(file);
      }
      await onSave({ amount, includes: includesOut, note, inclusions: answers, ...(mode === 'link' ? { link: linkOk?.ok ? linkOk.url : '' } : mode === '' && start.link ? { link: '' } : {}) });
    }, 'Quote sent. The couple can see it now.');
  const seg = (id: string, a: InclusionAnswer['a']) => {
    const on = answers[id]?.a === a;
    return (
      <button
        key={a}
        type="button"
        aria-pressed={on}
        disabled={locked}
        onClick={() => setAnswers({ ...answers, [id]: { a } })}
        className={`flex-1 min-h-[44px] px-2 border text-[14px] cursor-pointer first:rounded-l-full last:rounded-r-full ${on ? 'bg-[#33402f] text-[#f3ecd6] border-[#33402f]' : 'bg-white border-[#c6b794]'}`}
        style={on ? undefined : { color: INK }}
      >
        {a === 'yes' ? 'Yes' : a === 'no' ? 'No' : 'Extra cost'}
      </button>
    );
  };
  return (
    <section aria-label="Your quote" className="flex flex-col gap-3">
      <h3 className="m-0 text-[18px] font-semibold" style={{ color: INK }}>
        Your quote
      </h3>
      {locked && <p className="m-0 text-[14px]" style={{ color: SOFT }}>The couple has accepted this quote, so it can’t change now. Message them if anything’s different.</p>}
      <label className="flex flex-col gap-1 text-[14px]" style={{ color: SOFT }}>
        Price ($){items.length > 0 ? ': the items below, added up' : ''}
        <input inputMode="numeric" required disabled={locked || items.length > 0} value={items.length ? String(itemsTotal) : price} onChange={(e) => setPrice(e.target.value)} className={field} style={{ color: INK }} />
        {!items.length && (() => {
          const a = amountOf(price);
          return a && !a.ok ? <span role="alert" className="text-[13px] text-[#7a4a37]">{a.why}</span> : null;
        })()}
      </label>
      {!locked && (
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
          {items.length > 0 && <legend className="text-[14px] mb-1" style={{ color: SOFT }}>The price, item by item</legend>}
          {items.map((x, i) => (
            <div key={i} className="flex flex-col gap-1">
              <div className="flex gap-2 items-center flex-wrap">
                <input aria-label={`Item ${i + 1}`} value={x.what} maxLength={120} placeholder="Bridal bouquet" onChange={(e) => setItems(items.map((y, j) => (j === i ? { ...y, what: e.target.value } : y)))} className={`${field} flex-[3_1_12rem] min-w-0`} style={{ color: INK }} />
                <input aria-label={`Item ${i + 1} price`} inputMode="numeric" value={x.amount} placeholder="$0" onChange={(e) => setItems(items.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} className={`${field} flex-[1_1_6rem] min-w-[84px] text-right`} style={{ color: INK }} />
                <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => setItems(items.filter((_, j) => j !== i))} className="flex-none w-11 h-11 rounded-full border border-[#c6b794] bg-white text-[18px] leading-none cursor-pointer" style={{ color: INK }}>
                  ×
                </button>
              </div>
              {itemProblem(x) && <span role="alert" className="text-[13px] text-[#7a4a37]">{itemProblem(x)}</span>}
            </div>
          ))}
          <button type="button" onClick={() => setItems([...items, { what: '', amount: items.length ? '' : price }])} className="self-start min-h-[44px] px-4 rounded-full border border-[#c6b794] bg-white text-[14px] cursor-pointer" style={{ color: INK }}>
            {items.length ? 'Add an item' : 'Break the price into items'}
          </button>
        </fieldset>
      )}
      {asked.length > 0 && (
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
          <legend className="text-[14px] mb-1" style={{ color: SOFT }}>
            What they asked about
          </legend>
          {asked.map((x) => (
            <div key={x.id} className="flex flex-col gap-1">
              <span className="text-[15px]" style={{ color: INK }}>
                {x.label}
              </span>
              <div role="group" aria-label={x.label} className="flex">
                {(['yes', 'no', 'extra'] as const).map((a) => seg(x.id, a))}
              </div>
              {answers[x.id]?.a === 'extra' && (
                <input
                  inputMode="numeric"
                  aria-label={`${x.label}: extra cost ($, optional)`}
                  placeholder="Extra cost ($, optional)"
                  disabled={locked}
                  value={answers[x.id]?.amount ?? ''}
                  onChange={(e) => {
                    const n = Math.min(100_000, Math.round(Number(e.target.value.replace(/[^\d]/g, '')) || 0));
                    setAnswers({ ...answers, [x.id]: { a: 'extra', ...(e.target.value.trim() ? { amount: n } : {}) } });
                  }}
                  className={field}
                  style={{ color: INK }}
                />
              )}
            </div>
          ))}
        </fieldset>
      )}
      <label className="flex flex-col gap-1 text-[14px]" style={{ color: SOFT }}>
        What’s included (optional)
        <input disabled={locked} maxLength={1000} value={includes} onChange={(e) => setIncludes(e.target.value)} className={field} style={{ color: INK }} />
      </label>
      <div className="flex gap-2">
        <label className={`flex-1 inline-flex items-center justify-center min-h-[44px] px-3 rounded-full border border-[#c6b794] bg-white text-[14px] font-semibold cursor-pointer ${locked ? 'opacity-50 pointer-events-none' : ''}`} style={{ color: INK }}>
          Upload your quote
          <input
            type="file"
            className="sr-only"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.heic,.heif"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0] ?? null;
              setFile(f);
              if (f) {
                setMode('file');
                setLink('');
              }
            }}
          />
        </label>
        <button type="button" disabled={locked} onClick={() => (setMode('link'), setFile(null))} className="flex-1 min-h-[44px] px-3 rounded-full border border-[#c6b794] bg-white text-[14px] font-semibold cursor-pointer" style={{ color: INK }}>
          Paste a link
        </button>
      </div>
      {mode === 'file' && (
        <div className="flex items-center gap-2 text-[14px]" style={{ color: INK }}>
          <span className="flex-1 min-w-0 truncate">{file ? `${file.name} · ${size(file.size)}` : <a href={fileUrl} target="_blank" rel="noopener noreferrer" style={{ color: INK }}>{start.file}</a>}</span>
          {!locked && (
            <button type="button" onClick={() => (setFile(null), setMode(''))} className="min-h-[44px] px-3 border-0 bg-transparent underline cursor-pointer" style={{ color: SOFT }}>
              Remove
            </button>
          )}
        </div>
      )}
      {mode === 'link' && (
        <label className="flex flex-col gap-1 text-[14px]" style={{ color: SOFT }}>
          Link to your quote
          <input type="url" inputMode="url" disabled={locked} value={link} maxLength={2000} onChange={(e) => setLink(e.target.value)} placeholder="https://" className={field} style={{ color: INK }} />
          {linkOk && <span className="text-[13px]" style={{ color: linkOk.ok ? SOFT : '#7a4a37' }}>{linkOk.ok ? `The couple will see ${linkOk.host}` : linkOk.why}</span>}
        </label>
      )}
      <label className="flex flex-col gap-1 text-[14px]" style={{ color: SOFT }}>
        Note (optional)
        <input disabled={locked} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={field} style={{ color: INK }} />
      </label>
      {say && (
        <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
          {say}
        </p>
      )}
      {done && (
        <p role="status" className="m-0 text-[14px]" style={{ color: '#3d5a2c' }}>
          {done}
        </p>
      )}
      <div data-quote-actions className="sticky bottom-0 flex flex-wrap gap-2 py-2 bg-white">
        {!locked && (
          <button type="button" disabled={busy} onClick={() => void send()} className="flex-1 min-h-[44px] px-4 rounded-full border-0 text-[15px] font-semibold cursor-pointer" style={{ background: INK, color: '#fbf8f2' }}>
            {busy ? 'Sending…' : 'Send quote'}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => window.confirm('Decline this request? The couple will see you’ve declined.') && void run(onDecline, 'Declined.')} className="min-h-[44px] px-3 border-0 bg-transparent underline cursor-pointer text-[14px]" style={{ color: SOFT }}>
          Decline
        </button>
        {onUnavailable && date && (
          <button type="button" disabled={busy} onClick={() => window.confirm('Unavailable on this date? It goes on your calendar and the request is declined.') && void run(onUnavailable, 'Declined: unavailable on this date.')} className="min-h-[44px] px-3 border-0 bg-transparent underline cursor-pointer text-[14px]" style={{ color: SOFT }}>
            Unavailable on this date
          </button>
        )}
      </div>
    </section>
  );
}
