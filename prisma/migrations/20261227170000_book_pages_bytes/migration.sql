-- One picture that all pages share becomes a copy in every page file, so a file of 31 MB can need many GB.
-- An upload that is being checked now starts to count at 0. It is published or removed within 24 hours
ALTER TABLE "book_uploads" ADD COLUMN "pages_bytes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE book_uploads ADD CONSTRAINT book_uploads_pages_bytes CHECK (pages_bytes BETWEEN 0 AND 2097152000);
