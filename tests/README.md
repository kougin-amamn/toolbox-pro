# 試験

公開しないフォルダです(`.assetsignore` で除外)。必要な物(Node・Python・Playwright と Chromium)は開発環境に入っている物を使います。CDN のライブラリは読み込まず、止めるか `stubs/` の偽物に差し替えます。

| コマンド | 確かめること | かかる時間の目安 |
| --- | --- | --- |
| `node tests/core.js` | 計算部分(`*-core.js` と `common/env.js`)の試験を全部 | 1秒 |
| `node tests/core.js env` | 名前が `env` で始まる試験だけ | 1秒 |
| `node tests/smoke.js tools/<slug>` | そのページの起動・昼夜のテーマ・テーマボタン・幅 390px・環境情報12行・エラーが無いこと | 1ページ2〜3秒 |
| `node tests/smoke.js all` | 一覧・ランチャー・全ツールで同じ確認 | 2〜3分 |
| `node tests/smoke.js tools/<slug> --logs` | 上に加えて、各ページのログを出す | — |
| `node tests/scenarios/dj-turntable-pro.js` | DJターンテーブル Pro の通し試験(作った曲を2台に読み込み、BPM・START・メーター・クロスフェーダー・スクラッチ・ホットキュー) | 10秒 |
| `node tests/scenarios/dj-decks.js` | DJデッキの通し試験(作った WAV を2台に読み込み、波形・スクラッチ(1周で 1.8 秒)・PLAY・CUE・LOOP・HOT CUE・STOP ALL・RESET MIXER、読めない曲、ログにファイル名が無い) | 5秒 |
| `node tests/scenarios/music-player.js` | 音楽プレイヤー: 保存した曲が読み込み直した後も出る、保存していない曲が「再選択待ち」で残り、選び直すと元の曲に戻る(重複しない。名前の違うコピーもハッシュ値で同じと分かる)、消した曲がプレイリストから消える、まとめて保存の印。イコライザの帯域の形と音量の下げ方、ミュート、シャッフル・リピートのキュー。ミラーバー(並びと、柱・映り込みの濃さ)。上下対称と中が空の折れ線が無い事。塗り潰しの2種類(並び、塗った所の広さ、映り込みの塗り)。円形折れ線(中を塗らない)。3D ウォーターフォール(three.js の代わりで、描く回数・行・失敗の時の案内)。3D バー(24本・透明・毎フレーム描く・止まると描かない・シェーダーの失敗の時)。3D グリッド(行が増えた時だけ描く・ドラッグ・発光が読めない時)。4つの 3D はどれもドラッグで回り、視点のボタンは無い。ローカルとオンラインのタブ(分け方・押したタブの曲だけでキュー・並べ替え)と、操作の後の動き(✓・件数・光る・詰まる、動きを減らす設定) | 25秒 |
| `node tests/scenarios/stem-splitter.js` | 音源分離: 作った WAV を読み、偽の ONNX Runtime で4パートに分ける(手順と割合の進み具合・ログ・パートの並び・WAV の中身)、MP3 で2回目(モデルを取り直さない)、中止、実行エンジンが読めない時、ログにファイル名が無い、幅 360px | 8秒 |
| `node tests/scenarios/color-theme.js` | カラーテーマ: 一覧から選ぶと色が変わる、読み込み直しても残る、標準に戻せる、エラーが出ない | 3秒 |

出力は合格なら `OK <名前>` の1行、不合格なら理由を並べます。

## 中身

| 場所 | 役割 |
| --- | --- |
| `lib/harness.js` | サイトを http で配信し、ページを開いてログを集める共通部品(`launch()` → `open(パス, 設定)`) |
| `core/*.test.js` | 計算部分の試験(`assert` を使う。1ファイル1対象) |
| `scenarios/*.js` | ツールごとの通し試験 |
| `stubs/` | CDN のライブラリの偽物(`open()` の `stubs` で使う)。`fake-three.js`: three.js(と 3D グリッドの発光の部品)の代わり。描かずに、描いた回数を `window.__threeRenders` に数える。`fake-ort.js`: ONNX Runtime Web の代わり(入力を4パートに 1/4 ずつ配る)。`fake-lame.js`: lamejs の代わり |

## 書き足す時

- 計算部分を作ったら `core/<slug>.test.js` を足す。
- 画面の操作が複雑なツール(通信・カメラ・音)は `scenarios/<slug>.js` を足し、`lib/harness.js` の `open()` を使う。
