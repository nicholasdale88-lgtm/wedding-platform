-- Save the date cards (send-24 item 3): when the couple ticked an invitation's save the date card off as received
-- (NULL: not yet). Shown only while the couple has "Save the date cards" switched on (Settings → What you're using).
ALTER TABLE invitation ADD COLUMN save_the_date_at TEXT;
