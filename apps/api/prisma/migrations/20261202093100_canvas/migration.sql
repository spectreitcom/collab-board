-- CreateTable
CREATE TABLE "canvas_elements" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "type" VARCHAR(32) NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "width" DOUBLE PRECISION NOT NULL,
    "height" DOUBLE PRECISION NOT NULL,
    "rotation" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "order_key" VARCHAR(128) NOT NULL,
    "opacity" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "parent_id" UUID,
    "properties" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "canvas_elements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "board_operations" (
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

    CONSTRAINT "board_operations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "canvas_elements_board_id_deleted_at_idx" ON "canvas_elements"("board_id", "deleted_at");

-- CreateIndex
CREATE INDEX "canvas_elements_board_id_order_key_idx" ON "canvas_elements"("board_id", "order_key");

-- CreateIndex
CREATE INDEX "canvas_elements_board_id_parent_id_idx" ON "canvas_elements"("board_id", "parent_id");

-- CreateIndex
CREATE INDEX "board_operations_board_id_created_at_idx" ON "board_operations"("board_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "board_operations_board_id_operation_id_key" ON "board_operations"("board_id", "operation_id");

-- CreateIndex
CREATE UNIQUE INDEX "board_operations_board_id_revision_key" ON "board_operations"("board_id", "revision");

-- AddForeignKey
ALTER TABLE "canvas_elements" ADD CONSTRAINT "canvas_elements_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_operations" ADD CONSTRAINT "board_operations_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Critical invariants as database constraints (spec 19); not expressible in the Prisma schema.
ALTER TABLE "canvas_elements"
    ADD CONSTRAINT "canvas_elements_opacity_check" CHECK ("opacity" >= 0 AND "opacity" <= 1),
    ADD CONSTRAINT "canvas_elements_size_check" CHECK ("width" > 0 AND "height" > 0),
    ADD CONSTRAINT "canvas_elements_rotation_check" CHECK ("rotation" >= 0 AND "rotation" < 360),
    ADD CONSTRAINT "canvas_elements_version_check" CHECK ("version" >= 1),
    ADD CONSTRAINT "canvas_elements_properties_check" CHECK (jsonb_typeof("properties") = 'object');

ALTER TABLE "board_operations"
    ADD CONSTRAINT "board_operations_revision_check" CHECK ("revision" >= 1);

ALTER TABLE "board_canvas_states"
    ADD CONSTRAINT "board_canvas_states_revision_check" CHECK ("revision" >= 0);
