-- Allow PDF receipts alongside JPEG images in the private receipts bucket
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'application/pdf']
WHERE id = 'receipts';
