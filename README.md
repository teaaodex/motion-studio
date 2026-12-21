# HTML Motion Studio

HTMLの画面から、カメラ移動や文字入力を含むプロモーション映像を制作するエディターです。

[エディターを開く](https://teamumisancodex.github.io/motion-studio/) ・ [使い方](README.txt) ・ [AI編集仕様](AI_FORMAT.md)

作品はブラウザー内に保存します。高画質の映像はPCで render.py を使って生成できます。

## v1.1.0

v1.0.2から継続開発した統合版です。v0.12.0の作品・バックアップ・素材版を現行形式で取り込めます。詳細は README.txt と AI_FORMAT.md。

配布物はこのリポジトリの同じコミットから生成してください。

```sh
python build_release.py --out dist
python -m unittest test_render.py
```

GitHub Pagesの配信元は引き続き main のルートです。

## v1.2.0-beta.3
単体HTMLにサンプル・資料・PCレンダラーのソースを内蔵し、作品と素材を含むStudio全体を再編集可能なHTMLとして保存できます。
`python build_release.py --out dist --update-index` で単体HTMLとHTTPS配信用ZIPを生成します。

## v1.3.0-beta.1 — 端末内高画質書き出し
- 書き出しは端末内 / PCの2タブ。WebCodecsの固定フレーム動画、可逆PNG連番ZIP、現在フレームPNG、明示的な簡易録画。
- 詳細な設計・制約・テスト手順は DIRECT_EXPORT_PLAN.md を参照。
