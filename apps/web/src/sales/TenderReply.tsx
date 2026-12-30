import { TENDER_KIND_LABEL, VENDOR_SEARCH, VENDOR_HEADING_LABEL, vendorHeading } from '@wp/shared';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { quoteApi, type TenderPage } from '../lib/api';
import { BRAND } from './brand';
import { TenderQuoteForm } from './TenderQuote';
import { JoinMeeting, MeetingComposer } from '../lib/Meeting';

/**
 * /vendors/request/:token (send-20: build-specs-04 Job 34, build-specs-05 Job 36): a business that isn't on The Yes
 * List answers one couple's request without an account and without paying: the request, where it's up to (the same
 * five words as Enquiries), the quote form, the conversation, Decline, and Claim your free listing (Job 14).
 */
const INK = '#33402f';
const SOFT = '#5b6a52';
const longDay = (ymd: string) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

export function TenderReplyPage() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const [page, setPage] = useState<TenderPage | null>(null);
  const [gone, setGone] = useState(false);
  const [text, setText] = useState('');
  const [claim, setClaim] = useState(params.get('claim') === '1');
  const load = () =>
    quoteApi.page(token).then(
      (p) => setPage(p),
      () => setGone(true),
    );
  useEffect(() => {
    document.title = `A couple’s request · ${BRAND}`;
    void quoteApi.page(token).then(
      (p) => setPage(p),
      () => setGone(true),
    );
  }, [token]);
  const join = `/vendors/join?intent=claim`;
  if (gone)
    return (
      <main className="min-h-screen px-4 py-12 bg-[#fbf8f0]" style={{ color: INK }}>
        <div className="max-w-[560px] mx-auto flex flex-col gap-4">
          <h1 className="m-0 text-[32px] font-normal">This link has expired</h1>
          <p className="m-0 text-[16px]" style={{ color: SOFT }}>
            Or it isn’t quite right. You can still list your business free.
          </p>
          <Link to={join} className="self-start inline-flex items-center min-h-[44px] px-5 rounded-full border no-underline font-semibold" style={{ color: INK, borderColor: INK }}>
            Claim your free listing
          </Link>
        </div>
      </main>
    );
  if (!page) return <main className="min-h-screen bg-[#fbf8f0]" />;
  const r = page.request;
  const heading = vendorHeading({ stage: page.declined ? 'lost' : page.quote.amount ? 'quoted' : 'new', viewed: true, declined: page.declined, quoteAmount: page.quote.amount });
  const what = (VENDOR_SEARCH[r.category]?.label ?? 'vendor').toLowerCase().replace(/s$/, '');
  return (
    <main className="min-h-screen px-4 pt-6 pb-24 bg-[#fbf8f0]" style={{ color: INK }}>
      <div className="max-w-[640px] mx-auto flex flex-col gap-5">
        <header className="flex items-center justify-between gap-3">
          <strong className="text-[15px]">{BRAND}</strong>
          <span className="py-1 px-3 rounded-full text-[13px] font-semibold bg-[#efe7d3]">{VENDOR_HEADING_LABEL[heading]}</span>
        </header>
        <section aria-label="Their request" className="flex flex-col gap-2 p-4 rounded-[16px] bg-white border border-[#e2d7bc]">
          <h1 className="m-0 text-[28px] font-normal leading-tight">
            {r.couple} would like a {what} {(TENDER_KIND_LABEL[r.kind as 'quote'] ?? 'Quote').toLowerCase()}
          </h1>
          <p className="m-0 text-[15px]">{[longDay(r.date), r.guests ? `about ${r.guests} guests` : '', r.venue].filter(Boolean).join(' · ')}</p>
          {r.budget !== null && <p className="m-0 text-[15px]">Their budget: ${r.budget.toLocaleString('en-AU')}</p>}
          {r.notes && <p className="m-0 text-[15px] whitespace-pre-line">{r.notes}</p>}
          {r.inclusions.length > 0 && <p className="m-0 text-[14px]" style={{ color: SOFT }}>They’d like: {r.inclusions.map((x) => x.label).join(', ')}</p>}
        </section>
        {!page.declined && (
          <div className="p-4 rounded-[16px] bg-white border border-[#e2d7bc]">
            <TenderQuoteForm
              asked={r.inclusions}
              start={{ amount: page.quote.amount, includes: page.quote.includes, note: page.quote.note, inclusions: page.quote.inclusions, file: page.quote.file?.name ?? '', link: page.quote.link, accepted: page.accepted }}
              onSave={async (b) => {
                await quoteApi.pageQuote(token, b);
                await load();
              }}
              onUpload={(f) => quoteApi.pageUpload(token, f)}
              fileUrl={quoteApi.pageFileUrl(token)}
              onDecline={async () => {
                await quoteApi.pageDecline(token);
                await load();
              }}
              onUnavailable={async () => {
                await quoteApi.pageUnavailable(token);
                await load();
              }}
              date={r.date}
            />
          </div>
        )}
        <section aria-label="Messages" className="flex flex-col gap-2">
          <h2 className="m-0 text-[18px] font-semibold">Messages</h2>
          {page.thread.map((m) => (
            <div key={m.id} className={`max-w-[85%] p-3 rounded-[14px] text-[15px] ${m.from === 'vendor' ? 'self-end bg-[#efe7d3]' : 'self-start bg-white border border-[#e2d7bc]'}`}>
              {m.body}
              <JoinMeeting body={m.body} />
            </div>
          ))}
          {!page.thread.length && <p className="m-0 text-[14px]" style={{ color: SOFT }}>No messages yet.</p>}
          <div className="flex gap-2">
            <input aria-label="Your message" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="Message the couple" className="flex-1 min-w-0 min-h-[44px] px-3 rounded-[10px] border border-[#c6b794] bg-white text-[15px]" />
            <button
              type="button"
              disabled={!text.trim()}
              onClick={() =>
                void quoteApi.pageMessage(token, text.trim()).then((x) => {
                  setPage({ ...page, thread: x.thread });
                  setText('');
                })
              }
              className="min-h-[44px] px-4 rounded-full border border-[#33402f] bg-white font-semibold cursor-pointer"
              style={{ color: INK }}
            >
              Message
            </button>
          </div>
          <MeetingComposer onSend={(t) => quoteApi.pageMessage(token, t).then((x) => setPage({ ...page, thread: x.thread }))} ink={INK} />
        </section>
        {!page.claimed && (
          <section aria-label="Claim your free listing" className="flex flex-col gap-2 p-4 rounded-[16px] border border-[#e2d7bc]">
            {/* Echo: placeholder */}
            <p className="m-0 text-[14px]" style={{ color: SOFT }}>
              Listing and replies are free. No lead fees, no paid ranking.
            </p>
            {claim ? (
              <Link to={join} className="self-start inline-flex items-center min-h-[44px] px-5 rounded-full border no-underline font-semibold" style={{ color: INK, borderColor: INK }}>
                Claim your free listing
              </Link>
            ) : (
              <button type="button" onClick={() => setClaim(true)} className="self-start min-h-[44px] px-5 rounded-full border bg-transparent font-semibold cursor-pointer" style={{ color: INK, borderColor: INK }}>
                Claim your free listing
              </button>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
