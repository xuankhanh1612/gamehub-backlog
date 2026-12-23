-- Lưu tiến trình từng game theo tài khoản (docs/nghiep-vu/107-luu-tien-trinh-game.md, chủ dự án 23/12/2026):
-- mở lại game đã chơi trên máy nào cũng vào đúng màn, đúng level, đúng số điểm.
--
-- Mỗi người chơi một dòng cho mỗi game. Chỉ tài khoản đã đăng nhập mới có dòng ở đây; khách giữ trên máy
-- (IndexedDB) và chuyển lên khi tạo tài khoản. Vì vậy app_private.merge_player không cần đổi.
--
-- "version"   số phiên bản dạng bản lưu do game đặt.
-- "data"      cả bản lưu: { version, level, score, progress, done, data, round }. NULL: người chơi đã "Chơi lại từ
--             đầu", hoặc ván xong và không còn gì để giữ. Máy chủ kiểm trước khi ghi: tối đa 32 KB, không email.
-- "rev"       tăng 1 mỗi lần ghi. Máy gửi kèm số nó đã thấy; số lệch nghĩa là máy khác vừa lưu, và bản của máy
--             kia không bị ghi đè âm thầm.
-- "previous"  bản dự phòng gần nhất: bản vừa bị thay khi hai máy khác nhau, khi chơi lại từ đầu, hay khi bản mới
--             lùi hẳn so với bản cũ.
--
-- Bản lưu chỉ để chơi tiếp. Bảng xếp hạng, kỷ lục, XP, thử thách ngày và Thách bạn không đọc bảng này.
-- Xoá tài khoản thì "Player" bị xoá theo, và các dòng ở đây cũng vậy.
-- Đọc và ghi chỉ qua máy chủ: RLS bật, không policy, không cấp quyền cho anon, authenticated.

CREATE TABLE "GameSave" (
    "playerId"   UUID        NOT NULL,
    "gameSlug"   VARCHAR(64) NOT NULL,
    "version"    INTEGER     NOT NULL,
    "data"       JSONB,
    "rev"        INTEGER     NOT NULL DEFAULT 1,
    "updatedAt"  TIMESTAMPTZ NOT NULL DEFAULT now(),
    "previous"   JSONB,
    "previousAt" TIMESTAMPTZ,
    -- Bắt đầu bằng "playerId" nên phục vụ luôn danh sách "Đang chơi dở" của một người.
    CONSTRAINT "GameSave_pkey" PRIMARY KEY ("playerId", "gameSlug"),
    CONSTRAINT "GameSave_player_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GameSave_slug_check" CHECK ("gameSlug" ~ '^[a-z0-9][a-z0-9-]*$'),
    CONSTRAINT "GameSave_version_check" CHECK ("version" BETWEEN 1 AND 9999),
    CONSTRAINT "GameSave_rev_check" CHECK ("rev" >= 1),
    -- Chốt chặn cuối. jsonb viết ra chữ có thêm dấu cách sau ":" và ",", nên rộng gấp đôi mức 32 KB của máy chủ.
    CONSTRAINT "GameSave_data_check" CHECK ("data" IS NULL OR (jsonb_typeof("data") = 'object' AND octet_length("data"::text) <= 65536)),
    CONSTRAINT "GameSave_previous_check" CHECK ("previous" IS NULL OR (jsonb_typeof("previous") = 'object' AND octet_length("previous"::text) <= 65536)),
    CONSTRAINT "GameSave_previousAt_check" CHECK (("previous" IS NULL) = ("previousAt" IS NULL))
);

ALTER TABLE "GameSave" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE 'REVOKE ALL ON "GameSave" FROM anon, authenticated';
    END IF;
END $$;
