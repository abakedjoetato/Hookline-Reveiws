-- "Start here": where the artist says the best part of their song begins
-- (seconds from the start). The host can jump straight to it. Null: none set.
ALTER TABLE "tracks" ADD COLUMN "startAtSeconds" INTEGER;
