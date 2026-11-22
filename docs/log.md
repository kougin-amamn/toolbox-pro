# 決定の履歴

サイト全体に関わる決定を、新しい順に書きます。今の決まりは各文書([CONCEPT.md](./CONCEPT.md)・`ui.md`・`site.md` や設計書)が正です(OKF の決まりで、この文書には YAML を付けない)。ここは、なぜそうなったかを後から追うための記録です。1つの設計書の中だけの決定は、その設計書の「決めてほしいこと」「実装の記録」に書きます。

この形は smartools の `docs/log.md` から取り入れました(2026-11-22)。smartools の決定は smartools の履歴にあります。

## 2026-11-22

- 音楽プレイヤーのビジュアライザーに「ミラーバー」(線の上に柱、下に薄くなる映り込み)を足した。
- 音楽プレイヤーのアイコンの線の太さをそろえた。CSS の `.icon` の1か所(2)だけで決め、SVG の中や場所ごとの規則では変えない。
- 音楽プレイヤーの 3D をスマホで大きく・くっきりさせた。描く細かさを最大 2 倍(約 100 万画素まで)にし、柱を低く(8.4 → 5)・太くして、カメラを寄せた。
- 音楽プレイヤーの 3D で、Android の実機で柱が出なかった。原因は、最初の描画で見えない柱を遠く(z 約 900 万)に置き、three.js が柱全体を「見えない」と覚えた事。視界の判定から外し、見えない行を手前に置くようにした。調べる途中で、シェーダーが使えない時の逃げ道と `?debug` の表示も足した。
- 音楽プレイヤーのビジュアライザーに「3D」を足した。再生中の音で一定の速さで流し、拍には合わせない。視点は 斜め・正面・真上 の切り替えだけ、色は高さの7色、three.js は jsDelivr で版を固定して、選んだ時だけ読む([design/music-player.md](./design/music-player.md))。
- 3D ウォーターフォールの試作を分析し、手元で直した([waterfall-prototype-review.md](./waterfall-prototype-review.md))。音楽プレイヤーへは、まず再生中の音で流す 3D の描画だけを入れ、拍の同期は精度を確かめてから足す案。
- 音楽プレイヤーで同じファイルかを、ファイル全体の SHA-256 で決めるようにした。何百曲を一度に追加する使い方は対象外とし、確実さを取った([design/music-player.md](./design/music-player.md))。
- 音楽プレイヤーにミュートを足した。音量のポップアップの中に置き、次に開いた時は覚えない([design/music-player.md](./design/music-player.md))。
- 音楽プレイヤーの3つの文書(仕様・UI 仕様・実装計画)を [design/music-player.md](./design/music-player.md) 1つにまとめた。今の状態だけを書き、経緯はこの履歴と git に任せる。使われていないファイル・関数・CSS を消した。
- smartools から写した文書のうち、Toolbox Pro に無い試験(ファイル転送・3Dランチャーなど)の説明と、smartools のツールを使った例を直した。
- 音楽プレイヤーの、点検で見つけた残りの不具合を直した。イコライザの帯域の形と音量の下げ方、シャッフルで曲を押すと順番に戻る事、MPEG-2 の MP3 の解析、壊れていた試験([music-player-review.md](./music-player-review.md) の 6 章)。
- 音楽プレイヤーの、保存した曲が次に開いた時に出ない不具合を直した。保存していない曲は起動時に消さず「再選択待ち」にし、ファイルを選び直すと元の曲に戻す([music-player-review.md](./music-player-review.md) の 6 章)。
- 音楽プレイヤーを点検した([music-player-review.md](./music-player-review.md))。保存した曲が次に開いた時に出ない不具合(A-1)と、それを直すと保存していない曲の情報が消える不具合(A-2)は、同時に直す。
- 文書を OKF(v0.2)の形にした。各文書の先頭に YAML、一覧は `index.md`、履歴はこの `log.md`。GitHub の入口として `README.md` を残す。ログの仕組みの設計書は、OKF で決まった名前 `log.md` とぶつかるため `design/log-system.md` にした。設計書の型は `design/template.md`、進め方は `workflow.md` に分けた。
- smartools の文書から、Toolbox Pro でも使える物を移した。3D の設計の項目([design-3d.md](./design-3d.md)。一覧からリンクだけあって、ファイルが無かった)、この決定の履歴、許可のボタンの名前の決まり([ui.md](./ui.md))。smartools 固有のサービス・デザインのコンセプト(Material 3 Expressive など)と、smartools のツールの設計書は移さない。

## 2026-11-21

- コンセプト v1.0 を決めた([CONCEPT.md](./CONCEPT.md))。Pro は「完成度の高さ」。smartools は日常の単機能、Toolbox Pro は継続的な作業を完遂するツール。

## 2026-11-15

- 心拍数計を smartools から移した。

## 2026-11-14

- 小説読み上げを smartools から移した。共通の部品(`common/`)は Toolbox Pro の物をそのまま使い、smartools の新しい `common/` は取り込まない。

## 2026-11-11

- smartools(bc99ce5)から写して始めた。表現の濃いツールを置くサイトとして、DJターンテーブル Pro と DJデッキを移した。共通の部品・試験の仕組み・整形の設定・文書も写し、以後はこのリポジトリで別に育てる。
- DJ の機械の画面は、`ui.md` の配色の例外(暗い固定の地、A ミント・B 琥珀)のまま持ってきた。

## 2026-11-08

以下は smartools で決め、2026-11-11 に引き継いだ決定です。

- ページを離れる時の後片付けを `ToolKit.addCleanup` / `addSave` にそろえた([design/page-exit.md](./design/page-exit.md))。
- 名前の決まりを「動詞から始める・取り出しは名詞+Of・略さない」にした([naming.md](./naming.md))。
