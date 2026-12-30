import { checkMeetingLink, meetingIn, meetingMessage } from '@wp/shared';
import { useState } from 'react';

/** A "Join the call" button under a message that carries a Google Meet, Teams or Zoom link (send-24 item 8). */
export function JoinMeeting({ body }: { body: string }) {
  const m = meetingIn(body);
  if (!m) return null;
  return (
    <a
      href={m.url}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2 self-start inline-flex items-center min-h-[44px] px-4 rounded-full no-underline text-[14px] font-semibold bg-[#33402f] text-[#fbf8f2]"
    >
      Join the {m.service} call
    </a>
  );
}

const when = (date: string, time: string) => {
  if (!date) return '';
  const d = new Date(`${date}T${time || '12:00'}`);
  const day = d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
  return time ? `${day}, ${d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase()}` : day;
};

/** For a vendor: send a video meeting (the link from their Meet, Teams or Zoom, and when) as a message. */
export function MeetingComposer({ onSend, ink = '#33402f' }: { onSend: (text: string) => Promise<unknown>; ink?: string }) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="self-start inline-flex items-center min-h-[44px] px-1 border-0 bg-transparent underline cursor-pointer text-[14px]" style={{ color: ink }}>
        Send a video meeting link
      </button>
    );
  const send = async () => {
    const c = checkMeetingLink(link);
    if (!c.ok) return setProblem(c.why);
    setProblem('');
    setBusy(true);
    try {
      await onSend(meetingMessage(c, when(date, time)));
      setOpen(false);
      setLink('');
      setDate('');
      setTime('');
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = 'min-h-[44px] px-3 rounded-[10px] border border-[#c6b794] bg-white text-[15px] w-full min-w-0';
  return (
    <div role="group" aria-label="Video meeting" className="flex flex-col gap-2 p-3 rounded-[12px] border border-[#c6b794] bg-[#fbf8f0]">
      <label className="flex flex-col gap-1 text-[13px]" style={{ color: ink }}>
        Meeting link (Google Meet, Microsoft Teams or Zoom)
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/…" inputMode="url" className={field} style={{ color: ink }} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[13px]" style={{ color: ink }}>
          Day
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} style={{ color: ink }} />
        </label>
        <label className="flex flex-col gap-1 text-[13px]" style={{ color: ink }}>
          Time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={field} style={{ color: ink }} />
        </label>
      </div>
      {problem && (
        <p role="alert" className="m-0 text-[13px] text-[#7a4a37]">
          {problem}
        </p>
      )}
      <div className="flex gap-3 items-center">
        <button type="button" disabled={busy || !link.trim()} onClick={() => void send()} className="min-h-[44px] px-5 rounded-full border-0 bg-[#33402f] text-[#fbf8f2] text-[14px] font-semibold cursor-pointer disabled:opacity-60">
          Send the meeting
        </button>
        <button type="button" onClick={() => setOpen(false)} className="inline-flex items-center min-h-[44px] px-2 border-0 bg-transparent underline cursor-pointer text-[14px]" style={{ color: ink }}>
          Cancel
        </button>
      </div>
    </div>
  );
}
