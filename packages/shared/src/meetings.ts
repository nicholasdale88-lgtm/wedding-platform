/**
 * Video meetings (send-24 item 8): a vendor sends a couple a Google Meet, Microsoft Teams or Zoom link in a
 * message, and the couple gets a "Join the call" button. Only those services' own https addresses make a button;
 * anything else stays plain text in the message.
 */
const SERVICES: [RegExp, string][] = [
  [/^meet\.google\.com$/, 'Google Meet'],
  [/^teams\.(microsoft|live)\.com$/, 'Microsoft Teams'],
  [/^([a-z0-9-]+\.)?zoom\.us$/, 'Zoom'],
];

export type MeetingLink = { url: string; service: string };

/** A pasted meeting link, checked: https, one of the services, no user name or odd port. */
export function checkMeetingLink(raw: string): ({ ok: true } & MeetingLink) | { ok: false; why: string } {
  const text = raw.trim();
  if (!text) return { ok: false, why: 'Paste the meeting link.' };
  if (text.length > 2000) return { ok: false, why: 'That link is too long.' };
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, why: 'That isn’t a web link. Paste the link that starts with https://' };
  }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return { ok: false, why: 'Use the meeting’s normal https:// link.' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  const hit = SERVICES.find(([re]) => re.test(host));
  if (!hit) return { ok: false, why: 'Use a Google Meet, Microsoft Teams or Zoom link.' };
  return { ok: true, url: u.toString(), service: hit[1] };
}

/** The first meeting link in a message, if there is one. */
export function meetingIn(body: string): MeetingLink | null {
  for (const m of body.matchAll(/https:\/\/[^\s<>"']+/g)) {
    const c = checkMeetingLink(m[0].replace(/[).,;!?]+$/, ''));
    if (c.ok) return { url: c.url, service: c.service };
  }
  return null;
}

/** The message a vendor sends: when, and the link. */
export function meetingMessage(link: MeetingLink, when: string, note = '') {
  return [`Video meeting on ${link.service}${when ? `: ${when}` : ''}`, note.trim(), `Join here: ${link.url}`].filter(Boolean).join('\n');
}
