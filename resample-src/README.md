# RE:SAMPLE (prototype)

スマホのブラウザで動くサンプラー PWA。好きな曲を読み込み、テンポ/キーを解析して16パッドに自動割り当てし、雰囲気を選んで演奏・録音・WAV書き出しまでできる。音声処理はすべて端末内(Web Audio API + AudioWorklet)。

- 開発: `npm install && npm run dev`(`--host` 付きなので同一LANのスマホから確認可)
- ビルド: `npm run build` → `../resample/` に出力(GitHub Pages の `/resample/` で配信)
- 依存: React / React DOM(MIT)、Vite / TypeScript(開発時のみ)。音声ライブラリは不使用。

## 実装状況

実装済み: 機材風UI、音源読込(6分まで)、BPM/拍/小節頭/キー推定、自動スライス(ループ4・チョップ4)、音量正規化、ゼロクロス境界+フェード、
パッド(タップ/長押し編集/同時発音/ワンショット・ループ/開始終了/音程/逆再生/音量)、
エフェクト(Slow・Pitch(速度と独立: WSOLA)・Lo-fi・Vinyl・Reverb・Delay・LPF・Reverse・Distortion・Bitcrusher・Stutter)、
リズム補正(クオンタイズ・ループの小節同期、解除可)、雰囲気プリセット6種+感覚パラメーター5種、ドラムパターン生成、
ベース/コードの調性追従、MAGIC(制約付きランダム)/UNDO/★保存、16ステップシーケンサー、トラック別音量、
マスター録音→WAV書き出し(共有シート)、PAD16 のマイク録音/ファイル読込、IndexedDB へのプロジェクト保存、オフライン対応。

未実装: 音源分離、楽曲構成の自動生成/提案。
