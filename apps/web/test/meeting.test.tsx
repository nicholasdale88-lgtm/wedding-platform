import { checkMeetingLink, meetingIn } from '@wp/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { JoinMeeting, MeetingComposer } from '../src/lib/Meeting';

describe('vendor video meetings (send-24 item 8)', () => {
  it('only Google Meet, Teams and Zoom https links count', () => {
    expect(checkMeetingLink('https://meet.google.com/abc-defg-hij')).toMatchObject({ ok: true, service: 'Google Meet' });
    expect(checkMeetingLink('https://teams.microsoft.com/l/meetup-join/xyz')).toMatchObject({ ok: true, service: 'Microsoft Teams' });
    expect(checkMeetingLink('https://us02web.zoom.us/j/123')).toMatchObject({ ok: true, service: 'Zoom' });
    for (const bad of ['http://meet.google.com/abc', 'https://meet.google.com.evil.example/abc', 'https://evilzoom.us/j/1', 'https://user:pw@meet.google.com/a', 'javascript:alert(1)', 'meet.google.com/abc'])
      expect(checkMeetingLink(bad).ok, bad).toBe(false);
    expect(meetingIn('Lovely! See you then.\nJoin here: https://meet.google.com/abc-defg-hij.')).toEqual({ url: 'https://meet.google.com/abc-defg-hij', service: 'Google Meet' });
    expect(meetingIn('Our portfolio: https://example.com/gallery')).toBeNull();
  });

  it('a message with a meeting link gets a Join button that opens it; others get none', () => {
    const { rerender } = render(<JoinMeeting body={'Video meeting on Zoom: Tue 12 Jan, 3:00pm\nJoin here: https://zoom.us/j/999'} />);
    const join = screen.getByRole('link', { name: 'Join the Zoom call' });
    expect(join).toHaveAttribute('href', 'https://zoom.us/j/999');
    expect(join).toHaveAttribute('rel', 'noopener noreferrer');
    rerender(<JoinMeeting body="See https://example.com" />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('a vendor sends the meeting as a message with when and the link, and a wrong link is said, not sent', async () => {
    const onSend = vi.fn(async () => {});
    render(<MeetingComposer onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send a video meeting link' }));
    const link = screen.getByLabelText(/Meeting link/);
    fireEvent.change(link, { target: { value: 'https://example.com/room' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the meeting' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Use a Google Meet, Microsoft Teams or Zoom link.');
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.change(link, { target: { value: 'https://teams.microsoft.com/l/meetup-join/abc' } });
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2027-01-12' } });
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '15:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the meeting' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    const text = (onSend.mock.calls[0] as unknown as [string])[0];
    expect(text).toMatch(/^Video meeting on Microsoft Teams: Tue,? 12 Jan, 3:00pm/);
    expect(text).toContain('Join here: https://teams.microsoft.com/l/meetup-join/abc');
    expect(meetingIn(text)?.service).toBe('Microsoft Teams');
  });
});
