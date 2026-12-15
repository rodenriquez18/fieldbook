-- Payment milestones and the production review (decision 0006, step 6; Rod: A, two fixed points).
-- New enum values go in their own migration so the next one can use them.
alter type public.payment_terms add value if not exists 'milestones';
alter type public.review_stage add value if not exists 'production';
