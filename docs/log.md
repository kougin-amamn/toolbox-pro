# 決定の履歴

サイト全体に関わる決定を、新しい順に書きます。今の決まりは各文書([CONCEPT.md](./CONCEPT.md)・`ui.md`・`site.md` や設計書)が正です。ここは、なぜそうなったかを後から追うための記録です。1つの設計書の中だけの決定は、その設計書の「決めてほしいこと」「実装の記録」に書きます。

この形は smartools の `docs/log.md` から取り入れました(2026-11-22)。smartools の決定は smartools の履歴にあります。

## 2026-11-22

- smartools の文書から、Toolbox Pro でも使える物を移した。3D の設計の項目([design-3d.md](./design-3d.md)。一覧からリンクだけあって、ファイルが無かった)、この決定の履歴、許可のボタンの名前の決まり([ui.md](./ui.md))。smartools 固有のサービス・デザインのコンセプト(Material 3 Expressive など)と、smartools のツールの設計書は移さない。

## 2026-11-21

- コンセプト v1.0 を決めた([CONCEPT.md](./CONCEPT.md))。Pro は「完成度の高さ」。smartools は日常の単機能、Toolbox Pro は継続的な作業を完遂するツール。

## 2026-11-14〜15

- 小説読み上げ(2026-11-14)と心拍数計(2026-11-15)を smartools から移した。共通の部品(`common/`)は Toolbox Pro の物をそのまま使い、smartools の新しい `common/` は取り込まない。

## 2026-11-11

- smartools(bc99ce5)から写して始めた。表現の濃いツールを置くサイトとして、DJターンテーブル Pro と DJデッキを移した。共通の部品・試験の仕組み・整形の設定・文書も写し、以後はこのリポジトリで別に育てる。
- DJ の機械の画面は、`ui.md` の配色の例外(暗い固定の地、A ミント・B 琥珀)のまま持ってきた。

## smartools から引き継いだ決定(2026-11-11 より前)

- 2026-11-08: ページを離れる時の後片付けを `ToolKit.addCleanup` / `addSave` にそろえた([design/page-exit.md](./design/page-exit.md))。
- 2026-11-08: 名前の決まりを「動詞から始める・取り出しは名詞+Of・略さない」にした([naming.md](./naming.md))。
