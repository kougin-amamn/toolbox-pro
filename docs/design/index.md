# 設計書の一覧

書く前に [設計書の型と書き方](./template.md) を読みます。新しい設計書を書いたら、ここに1行足します。

## 書き方

* [設計書の型と書き方](./template.md) - 設計書の章立て・書く量・書き方・AI と詰める進め方

## 共通部品

* [ログの仕組み](./log-system.md) - ログの仕組み(common/log.js)
* [環境の判定](./env.md) - OS・ブラウザ・端末の判定と環境情報の表(common/env.js)
* [端末の機能](./device.md) - 振動・コピー・カメラ・センサーなどの部品(common/device.js)
* [ページの土台](./page-base.md) - ヘッダのボタンと読み込み確認(common/site.js・各ページの HTML)
* [ページを離れる時の終了処理](./page-exit.md) - 画面を離れる時の保存と後片付け(common/device.js)。段 2 まで実装

## ツール

* [DJデッキ](./dj-decks.md) - 2台+ミキサーの分かりやすい版(tools/dj-decks)
* [DJターンテーブル Pro](./dj-turntable-pro.md) - 2台+ミキサーの高機能版(tools/dj-turntable-pro)
* [音楽プレイヤー 仕様](../MUSIC_PLAYER_SPEC.md) - 音楽プレイヤー(tools/music-player)の目的・範囲・受け入れ条件・現行実装の状態(docs の直下にある)
* [音楽プレイヤー UI 仕様](../MUSIC_PLAYER_UI.md) - 音楽プレイヤーの画面・操作・ビジュアライザー・アイコンの決まり
* [音楽プレイヤー 実装計画](../MUSIC_PLAYER_IMPLEMENTATION_PLAN.md) - 音楽プレイヤーのマイルストーン・技術選定・再計画

小説読み上げ(novel-reader)と心拍数計(heart-rate)の設計書は smartools にあり、まだ移していません。
