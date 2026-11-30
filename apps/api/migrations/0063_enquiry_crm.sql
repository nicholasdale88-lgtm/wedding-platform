-- Enquiries as a light CRM (send-16, build-specs-02 Job 19): the vendor's quote and deposit amounts (whole AUD, a
-- record only: nothing is charged) and a follow-up date. The stages are New enquiry, Quote sent, Follow up,
-- Booked, Deposit paid, Balance paid and Lost; the old "replied" becomes "followup".
ALTER TABLE vendor_enquiry ADD COLUMN quote_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vendor_enquiry ADD COLUMN deposit_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vendor_enquiry ADD COLUMN follow_up_on TEXT;
-- data-safe: renames one stage value (replied becomes followup, the same step in the new pipeline); no row or other column changes, and the code also reads an old 'replied' as followup.
UPDATE vendor_enquiry SET stage = 'followup' WHERE stage = 'replied';
CREATE INDEX vendor_enquiry_follow_up ON vendor_enquiry (listing_id, follow_up_on);
