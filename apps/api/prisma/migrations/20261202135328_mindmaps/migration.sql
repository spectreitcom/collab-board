-- CreateTable
CREATE TABLE "mind_maps" (
    "board_id" UUID NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "layout" VARCHAR(16) NOT NULL DEFAULT 'MAP',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mind_maps_pkey" PRIMARY KEY ("board_id")
);

-- CreateTable
CREATE TABLE "mind_map_topics" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "parent_id" UUID,
    "order_key" VARCHAR(128) NOT NULL,
    "side" VARCHAR(8),
    "title" VARCHAR(2000) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "mind_map_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mind_map_operations" (
    "id" UUID NOT NULL,
    "operation_id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "revision" BIGINT NOT NULL,
    "base_revision" BIGINT NOT NULL,
    "actor_id" UUID NOT NULL,
    "client_id" VARCHAR(64) NOT NULL,
    "type" VARCHAR(32) NOT NULL,
    "payload" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mind_map_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mind_map_view_states" (
    "board_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "collapsed" UUID[],
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mind_map_view_states_pkey" PRIMARY KEY ("board_id","user_id")
);

-- CreateIndex
CREATE INDEX "mind_map_topics_board_id_deleted_at_idx" ON "mind_map_topics"("board_id", "deleted_at");

-- CreateIndex
CREATE INDEX "mind_map_topics_board_id_parent_id_idx" ON "mind_map_topics"("board_id", "parent_id");

-- CreateIndex
CREATE INDEX "mind_map_operations_board_id_created_at_idx" ON "mind_map_operations"("board_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "mind_map_operations_board_id_operation_id_key" ON "mind_map_operations"("board_id", "operation_id");

-- CreateIndex
CREATE UNIQUE INDEX "mind_map_operations_board_id_revision_key" ON "mind_map_operations"("board_id", "revision");

-- AddForeignKey
ALTER TABLE "mind_maps" ADD CONSTRAINT "mind_maps_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mind_map_topics" ADD CONSTRAINT "mind_map_topics_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mind_map_operations" ADD CONSTRAINT "mind_map_operations_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mind_map_view_states" ADD CONSTRAINT "mind_map_view_states_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
