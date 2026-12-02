-- AlterTable
ALTER TABLE "mind_map_topics" ADD COLUMN     "hyperlink" VARCHAR(2048),
ADD COLUMN     "image" JSONB,
ADD COLUMN     "labels" VARCHAR(50)[] DEFAULT ARRAY[]::VARCHAR(50)[],
ADD COLUMN     "markers" VARCHAR(32)[] DEFAULT ARRAY[]::VARCHAR(32)[],
ADD COLUMN     "note" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "style" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "mind_maps" ADD COLUMN     "branch_coloring" VARCHAR(16) NOT NULL DEFAULT 'NONE',
ADD COLUMN     "line_style" VARCHAR(16) NOT NULL DEFAULT 'CURVED',
ADD COLUMN     "theme" VARCHAR(16) NOT NULL DEFAULT 'default';
