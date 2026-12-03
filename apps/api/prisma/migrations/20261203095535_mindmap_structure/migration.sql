-- AlterTable
ALTER TABLE "mind_map_topics" ADD COLUMN     "floating_x" DOUBLE PRECISION,
ADD COLUMN     "floating_y" DOUBLE PRECISION,
ADD COLUMN     "summary_id" UUID;

-- CreateTable
CREATE TABLE "mind_map_relationships" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "from_topic_id" UUID NOT NULL,
    "to_topic_id" UUID NOT NULL,
    "label" VARCHAR(200) NOT NULL DEFAULT '',
    "controls" JSONB NOT NULL,
    "start_arrow" VARCHAR(8) NOT NULL,
    "end_arrow" VARCHAR(8) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "mind_map_relationships_pkey" PRIMARY KEY ("board_id","id")
);

-- CreateTable
CREATE TABLE "mind_map_ranges" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "parent_topic_id" UUID NOT NULL,
    "member_ids" UUID[],
    "topic_id" UUID,
    "title" VARCHAR(200) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "mind_map_ranges_pkey" PRIMARY KEY ("board_id","id")
);

-- CreateIndex
CREATE INDEX "mind_map_relationships_board_id_deleted_at_idx" ON "mind_map_relationships"("board_id", "deleted_at");

-- CreateIndex
CREATE INDEX "mind_map_ranges_board_id_parent_topic_id_idx" ON "mind_map_ranges"("board_id", "parent_topic_id");

-- AddForeignKey
ALTER TABLE "mind_map_relationships" ADD CONSTRAINT "mind_map_relationships_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mind_map_ranges" ADD CONSTRAINT "mind_map_ranges_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
