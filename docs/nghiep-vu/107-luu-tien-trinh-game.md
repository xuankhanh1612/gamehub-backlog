# 107 · Lưu tiến trình từng game

Lập ngày 23/12/2026.

**Chủ dự án (23/12/2026):** "Nhớ lưu tiến trình chơi từng game của game thủ vào bộ nhớ toàn cục như là sổ tay, để khi game thủ quay lại các game cũ đã chơi thì vào đúng màn, đúng level, đúng số điểm họ đã từng chơi."

Đợt 1 gồm phần nền, chuẩn cho studio và ba game mẫu: `molecule-lab`, `merge-2048`, `river-detective`. Cách áp cho các game còn lại ở mục 7.

## 1. Các phần

| Phần | Ở đâu |
| --- | --- |
| Lệnh SDK `G9K.load`, `G9K.save`, `G9K.clearSave` | `public/g/g9k.js` |
| Nút "Chơi lại từ đầu" có một bước hỏi | `StartOver` trong `public/g/shell.js` |
| Chuẩn bản lưu và bộ kiểm | `src/lib/save/standard.ts` |
| Trả lời game, giữ trên máy, gửi lên tài khoản | `src/lib/save/desk.ts`, nối vào trang chơi ở `src/components/play/use-game-save.ts` |
| Chọn bản nào khi hai máy khác nhau | `src/lib/save/decide.ts` |
| Bảng `GameSave`, API `GET`/`PUT /api/player/saves` | migration `20270126110000_game_save`, `src/lib/save/server.ts` |
| Hộp hỏi, dòng "ván mới", danh sách "Đang chơi dở" | `src/components/saves/` |
| Công cụ cho studio | `/playground/test-game#saved-progress`, `kits/starter-html5/` |

## 2. Người chơi thấy gì

1. Mở game đã chơi là vào thẳng chỗ cũ, không có màn chờ chen vào.
2. Màn chờ hoặc màn tạm dừng có nút nhỏ **"Chơi lại từ đầu"**. Bấm thì hỏi một câu; nút "Giữ lại" được chọn sẵn.
3. Hai máy giữ hai tiến trình tách nhau, và bản cũ hơn lại tiến xa hơn rõ rệt: hỏi **"Tiếp tục ở máy này hay máy kia?"** trước khi game mở. Không bao giờ hỏi giữa ván.
4. Ván Thách bạn và thử thách ngày luôn là ván mới. Nếu có ván đang dở, dưới khung game có một dòng nói ván đó vẫn được giữ.
5. Đầu trang **Sổ tay học tập** (`/me/notebook`) có mục **"Đang chơi dở"**: tên game, màn, điểm và nút "Chơi tiếp". Nhiều nhất 6 game, không chấm đỏ, không thông báo.

## 3. Chuẩn bản lưu, phiên bản 1

```js
G9K.load().then(function (save) { /* bản gần nhất, hoặc null */ });
G9K.save({ version: 1, level: 4, score: 1200, progress: 37, data: { stars: [3, 2, 1] }, round: { moves: 'lurd' } });
G9K.clearSave();
```

| Trường | Bắt buộc | Quy ước |
| --- | --- | --- |
| `version` | có | số nguyên 1–9999 của game; đổi dạng `data` hay `round` thì tăng lên |
| `level` | không | màn đang chơi, hiện cho người chơi ("Màn 4") |
| `score` | không | điểm hiện tại, hiện cho người chơi |
| `progress` | nên có | số nguyên chỉ tăng khi người chơi tiến xa hơn; dùng để so hai máy |
| `done` | không | `true` khi không còn gì để chơi: game không nằm trong "Đang chơi dở" |
| `data` | không | thứ giữ từ ván này sang ván khác: màn đã qua, sao, sổ trong game |
| `round` | không | ván đang dở. Ván Thách bạn và thử thách ngày nhận bản lưu **không có** phần này |

Luật:

- Tối đa **32 KB** JSON (UTF-8). Quá thì `save()` trả `false` và console ghi rõ số byte. Mức này để bản lưu cuối còn gửi kịp lúc trang đóng (trình duyệt cho tối đa 64 KB).
- **Không có dữ liệu cá nhân.** Bản lưu có địa chỉ email bị từ chối ở SDK, ở trang và ở máy chủ. Tên thật thì máy không nhận ra được, nên người duyệt game phải đọc mã.
- Lưu khi xong màn, sau một nước đi, khi tạm dừng. SDK gộp các lần gọi trong một giây và gửi lần cuối khi ẩn tab.
- `load()` chỉ gọi một lần, trước màn đầu tiên. `save()` gọi trước khi `load()` trả lời thì bị bỏ qua, để một ván mới không đè lên bản cũ.
- **Tính lại điểm, đừng tin số đã lưu** (mục 6).

## 4. Lưu và đồng bộ

- **Khách:** chỉ trên máy, IndexedDB kho `meta`, khoá `save:<playerId>:<game>`. Không gửi đi đâu.
- **Tài khoản:** trên máy trước, rồi gửi lên máy chủ: 5 giây sau khi qua màn, 30 giây một lần khi đang chơi, và ngay khi ẩn tab hay rời trang.
- **Mở game:** đọc bản trên máy và bản trên máy chủ (chờ tối đa 2,5 giây; mạng chậm thì mở bằng bản trên máy).

| Tình huống | Chọn |
| --- | --- |
| Một bản được chơi tiếp từ bản kia | bản mới hơn, không hỏi |
| Hai bản tách nhau | bản mới nhất theo **giờ máy chủ** (đã bù giờ sai của máy) |
| Hai bản tách nhau, bản cũ hơn tiến xa hơn rõ rệt | hỏi người chơi |
| Đang chơi thì máy khác vừa lưu | nếu bản kia xa hơn rõ rệt thì giữ nguyên nó và hỏi ở lần mở sau; nếu không thì ghi bản đang chơi, bản kia thành bản dự phòng |

"Xa hơn rõ rệt" là màn cao hơn; cùng màn thì `progress` (hoặc `score`) hơn quá 10%.

- **Bản dự phòng gần nhất** giữ ở cả máy và máy chủ: bản không được chọn, bản trước khi chơi lại từ đầu, và bản cũ khi bản mới lùi hẳn. Chưa có nút lấy lại; cần thì admin đọc cột `previous`.
- **Khách tạo tài khoản hay đăng nhập:** bản trên máy chuyển sang tài khoản và gửi lên. Tài khoản đã có bản riêng thì so ở lần mở game.
- **Đăng xuất:** bản đã gửi được xoá khỏi máy. Bản chưa gửi được giữ lại dưới mã của tài khoản đó.
- **Chơi riêng lẻ** (trang ngoại tuyến): SDK giữ bản lưu trong localStorage; lần sau mở trên Game9K thì trang nhận vào.
- **localStorage cũ của từng game:** `G9K.load({ oldKey, convert })` chuyển một lần. Khoá cũ chỉ bị xoá khi trang báo đã lưu xong. Trên máy dùng chung, tiến trình cũ vào người mở game đầu tiên.

## 5. Database

Migration `20270126110000_game_save`: bảng `GameSave`, khoá (`playerId`, `gameSlug`). RLS bật, thu quyền `anon` và `authenticated`, CHECK 64 KB cho dạng chữ của `jsonb` (rộng hơn 32 KB vì Postgres thêm dấu cách). Xoá tài khoản thì xoá theo. `rev` tăng mỗi lần ghi, và mỗi lần ghi phải nêu `rev` đã thấy, nên hai máy ghi cùng lúc thì một máy được báo.

Chưa áp migration thì API trả 503 và game vẫn lưu trên máy bình thường.

## 6. Công bằng

- Không mã nào của bảng xếp hạng, kỷ lục, XP, thử thách ngày hay Thách bạn đọc bản lưu. Tất cả vẫn chỉ tính từ `round_end`.
- Ván khôi phục rồi chơi xong vẫn gửi `round_end` như thường. Vì vậy game phải dựng lại điểm từ thứ kiểm được:
  - `merge-2048` lưu **hạt giống và các nước đi**, rồi chơi lại để ra bàn cờ và điểm;
  - `river-detective` lưu **các chuyến đò**, đi lại theo luật, sai luật thì bỏ;
  - `molecule-lab` tính sao từ nhiệm vụ đã xong, không đọc số sao trong bản lưu.
- Giới hạn: như trước nay, ai sửa mã trong trình duyệt của mình vẫn gửi được `round_end` giả. Việc đó do kiểm điểm bất thường (`GameScoreLimit`) lo, bản lưu không mở thêm đường mới.
- Thử thách ngày: khi game đó đang là thử thách hôm nay và người chơi chưa xong, `round` không được khôi phục. Xong thử thách thì mở lại được.

## 7. Áp cho các game còn lại

Phiên làm "Chip gợi ý + sổ học tập" cho game nào thì làm luôn phần này cho game đó.

1. **Chia trạng thái** thành `data` và `round` theo mục 3. Game hành động ngắn (dưới khoảng 2 phút) thường chỉ cần `data`.
2. **Khởi động sau `load()`:** đặt phần dựng màn đầu trong `G9K.load(...).then(...)`, `G9K.ready()` cũng ở trong đó.
3. **Chuyển khoá cũ:** `oldKey` là khoá localStorage đang dùng, `convert` trả về bản lưu mới. Bỏ hết `localStorage` tiến trình trong game. Cài đặt máy (tiếng, 2D/3D, tắt gợi ý) thì để lại localStorage.
4. **Kiểm bản lưu** như dữ liệu lạ: sai `version` hay sai dạng thì bắt đầu mới, không lỗi. Tính lại điểm.
5. **Hết ván:** lưu lại không có `round`. Game chỉ có một ván (như 2048) thì `G9K.save({ version: 1 })`.
6. **Không lưu vào `round`:** ván theo mã của bạn, câu đố của ngày, ván hai người.
7. **"Chơi lại từ đầu":** `StartOver({ text, cls, go })` ở màn chờ hoặc màn tạm dừng; `go` gọi `G9K.clearSave()` rồi dựng lại trạng thái đầu.
8. Game dùng khung chung: `round.resume()` của `Round()` vào thẳng ván, không qua màn bìa.
9. Test như `tests/player/game-save.test.ts` và `tests/mobile/game-save.test.mjs`; ảnh 390×844 và 1440×900.

| Game | `data` | `round` |
| --- | --- | --- |
| `carbon-chain`, `leaf-cell`, `pond-drop`, `meal-journey`, `heart-beat`, `nerve-path`, `rice-field`, `pea-garden` | sổ, kỷ lục, chỗ đã mở (phần game giữ qua buổi mới) | buổi đang chơi, theo mẫu `molecule-lab` |
| `immune-team`, `organ-tank`, `cell-patrol`, `chip-runner` | màn xa nhất, kỷ lục | không |
| `chess-ladder` | đối thủ đã thắng | các nước đi của ván dở |
| `chip-taxi-puzzle` | màn đã qua | các nước đi, theo mẫu `river-detective` |
| `sudoku`, `minesweeper`, `grid-reveal`, `forest-reveal` | màn, bộ sưu tập nếu có | đề (hạt giống) và các nước đi; đồng hồ lưu bằng giây đã chơi |
| `chain-fold` | màn đã qua | cách gấp hiện tại |
| `mental-math`, `snow-plow`, `snow-duel`, `snow-maze`, `tower-stack`, `star-raid`, `chip-courier` | màn hoặc kỷ lục nếu có | không |
| `gomoku`, `mandarin-square-capturing`, `chess-3d` | cấp độ máy | ván với máy; **không** lưu ván hai người |

Bảng này soạn từ mô tả và khoá localStorage, chưa đọc kỹ từng game. Phiên làm game đối chiếu lại trước khi viết. Tính điểm theo thời gian (`sudoku`, `minesweeper`): giây đã chơi trong bản lưu là số không tự kiểm được, cần quyết cách tính trước khi làm.
