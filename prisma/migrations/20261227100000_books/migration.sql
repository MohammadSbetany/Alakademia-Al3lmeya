-- CreateTable
CREATE TABLE "book_editions" (
    "id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "start_year_id" UUID,
    "title" TEXT,
    "current_file_id" UUID NOT NULL,
    "hidden_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "book_editions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_files" (
    "id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "original_name" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "page_count" INTEGER NOT NULL,
    "content_hash" TEXT NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "book_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_uploads" (
    "id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "original_name" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_upload_id" TEXT,
    "content_hash" TEXT,
    "page_count" INTEGER,
    "pages_ready" INTEGER NOT NULL DEFAULT 0,
    "removed_at" TIMESTAMPTZ(3),
    "last_activity_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "book_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_upload_parts" (
    "upload_id" UUID NOT NULL,
    "part" SMALLINT NOT NULL,
    "etag" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,

    CONSTRAINT "book_upload_parts_pkey" PRIMARY KEY ("upload_id","part")
);

-- CreateTable
CREATE TABLE "reading_positions" (
    "user_id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "page" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reading_positions_pkey" PRIMARY KEY ("user_id","edition_id")
);

-- CreateIndex
CREATE INDEX "book_editions_start_year_id_idx" ON "book_editions"("start_year_id");

-- CreateIndex
CREATE UNIQUE INDEX "book_editions_subject_id_start_year_id_key" ON "book_editions"("subject_id", "start_year_id");

-- CreateIndex
CREATE INDEX "book_files_edition_id_idx" ON "book_files"("edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "book_files_id_edition_id_key" ON "book_files"("id", "edition_id");

-- CreateIndex
CREATE INDEX "book_uploads_subject_id_idx" ON "book_uploads"("subject_id");

-- CreateIndex
CREATE INDEX "book_uploads_last_activity_at_idx" ON "book_uploads"("last_activity_at");

-- CreateIndex
CREATE INDEX "reading_positions_edition_id_idx" ON "reading_positions"("edition_id");

-- AddForeignKey
ALTER TABLE "book_editions" ADD CONSTRAINT "book_editions_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_editions" ADD CONSTRAINT "book_editions_start_year_id_fkey" FOREIGN KEY ("start_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_editions" ADD CONSTRAINT "book_editions_current_file_id_id_fkey" FOREIGN KEY ("current_file_id", "id") REFERENCES "book_files"("id", "edition_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_files" ADD CONSTRAINT "book_files_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "book_editions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_files" ADD CONSTRAINT "book_files_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_uploads" ADD CONSTRAINT "book_uploads_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_uploads" ADD CONSTRAINT "book_uploads_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_upload_parts" ADD CONSTRAINT "book_upload_parts_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "book_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_positions" ADD CONSTRAINT "reading_positions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_positions" ADD CONSTRAINT "reading_positions_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "book_editions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

