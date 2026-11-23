---
okf_version: "0.2"
---

# 文書の一覧

このフォルダは、サイトを作る人(と AI)向けの文書の束です。形は [OKF(Open Knowledge Format)](https://github.com/GoogleCloudPlatform/open-knowledge-format) v0.2 に合わせ、各文書の先頭に `type`・`title`・`description` などの YAML を書きます(書き方は下の「OKF の書き方」)。公開サイトには出しません。必要な物だけ読みます。

## 考え方

* [コンセプト v1.0](./CONCEPT.md) - Toolbox Pro が何のためにあり、Pro とは何か(設計原則・品質ゲート)。いちばん上の考え方で、ほかの文書と食い違ったらこちらを優先する

## 決まり

* [作業の進め方](./workflow.md) - 新しいツールの作り方と、設計書・試験をどこまでやるか
* [サイトの構成](./site.md) - フォルダ・読み込み順・一覧(index-data.json)・ランチャー・公開の仕組み
* [共通部品の使い方](./common.md) - common/ の部品(ToolKit・site.js がすること)を使う・直す時
* [画面の決まり](./ui.md) - 配色・ヘッダ・設定シート・ボタン・アイコンを作る時
* [ログの書き方](./logging.md) - ツールでログを書く時の決まり
* [名前の付け方](./naming.md) - 関数・変数・公開名の決まり(略さない)
* [ソースの整形](./format.md) - Prettier の設定と、整形しない物
* [ブラウザと端末の注意](./lessons.md) - カメラ・センサー・音・描画・iPhone など、つまずきやすい機能を使う時
* [3D の設計で決めること](./design-3d.md) - 3D の画面の設計で決める項目(見た目・操作・性能・壊れにくさ・試験)
* [用語集](./glossary.md) - 設計書と文書で使う言葉

## 設計書

* [設計書の一覧](./design/index.md) - アプリと共通部品の設計書(作る前に書く)と、その型

## 点検

* [3D ウォーターフォールの試作の分析(2026-11-22)](./waterfall-prototype-review.md) - 3D スペクトラム・ウォーターフォールの試作を、コスパの観点で測って直した結果と、音楽プレイヤーへの取り込み方の案。試作のページは prototypes/ にある
* [3D 波形グリッドの試作の分析(2026-11-24)](./wave-grid-review.md) - 3D 波形グリッドの試作を、コスパの観点で調べた結果と、音楽プレイヤーへの取り込み方(3D グリッド)。試作は prototypes/three-wave-grid/ にある
* [音楽プレイヤーの点検(2026-11-22)](./music-player-review.md) - 音楽プレイヤー(tools/music-player)を、コンセプト・仕様・サイトの決まりに照らして点検した結果と、直す順番の案

## 履歴

* [決定の履歴](./log.md) - サイト全体に関わる決定を日付順に(なぜそうなったかを後から追うため)

## ほか

* [試験の動かし方](../tests/README.md) - 試験の種類と動かし方(docs の束の外)

## OKF の書き方

* 文書(`index.md`・`log.md` 以外の `.md`)の先頭に YAML を書く。`type` は必ず書く。ほかに `title`・`description`(1文。この一覧の説明と同じ)・`tags`・`status`(`draft` / `stable` / `deprecated`)・`resource`(主なファイルやフォルダ)。
* `type` は次のどれか: `Concept`(考え方)/ `Guide`(決まり・手引き)/ `Glossary` / `Design`(設計書)/ `Plan`(計画)/ `Template`(型)/ `Review`(点検の結果)/ `Readme`(GitHub の入口)。
* `index.md`(一覧)には YAML を書かない(この束のいちばん上の `index.md` の `okf_version` だけ)。文書を足したら、その階の `index.md` に`* [題](./ファイル) - 説明`を1行足す。
* `log.md`(決定の履歴)は `## YYYY-MM-DD` の見出しで新しい順。
* `index.md` と `log.md` は OKF で決まった名前なので、ほかの文書の名前に使わない(ログの仕組みの設計書は `design/log-system.md`)。
* 状態の細かい段階(「段 2 まで実装」「要確認」)と日付は、今までどおり本文の冒頭に書く。
