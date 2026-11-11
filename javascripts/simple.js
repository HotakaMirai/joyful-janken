// ==============================
// simple.js — シンプル版じゃんけんのロジック（効果音を加えた版）
// ・勝敗に合わせて効果音を鳴らし、ON/OFF を切り替えられるようにする
// ・スコアと効果音の設定を localStorage に保存する（保存の関数は storage にまとめる）
// ・スコアのクラスと保存の形は、保存を加えた版（step-16）と同じ
// ==============================

// 厳格モード：宣言し忘れた変数などのうっかりミスを、エラーとして知らせてもらう
"use strict";

// ---- じゃんけんの手 ----
// 手ごとに「表示する絵文字」「日本語の名前」「勝つ相手」をまとめておく。
// 勝敗のルールをここに集めると、判定の if 文が短くなる。
const HANDS = {
  guu:   { emoji: "✊", label: "グー",   winsAgainst: "choki" },
  choki: { emoji: "✌️", label: "チョキ", winsAgainst: "paa" },
  paa:   { emoji: "✋", label: "パー",   winsAgainst: "guu" },
};

// 勝敗ごとのメッセージ
const MESSAGES = {
  player:   "やったね！あなたの勝ち！",
  computer: "コンピュータの勝ちです！",
  draw:     "あいこです！",
};

// 保存に使う名前。保存の形を変えたときに区別できるよう、版（v1）を付けておく
const SCORE_KEY    = "simple-janken-scores-v1";
const SETTINGS_KEY = "simple-janken-settings-v1";

// ---- スコアを記録するクラス ----
// # を付けたフィールドは、クラスの外から読み書きできない。
// スコアを変える方法を add() だけにして、勝手に書き換えられないようにする
class ScoreBoard {
  #scores = { player: 0, computer: 0 };

  // 保存してあった値から作る。形が正しくなければ、作らずに null を返す
  static from(value) {
    const isCount = (n) => Number.isInteger(n) && n >= 0;
    if (!isCount(value?.player) || !isCount(value?.computer)) {
      return null;
    }
    const board = new ScoreBoard();
    board.#scores = { player: value.player, computer: value.computer };
    return board;
  }

  // 1 回分の勝敗を記録する。あいこは数えない
  add(winner) {
    if (winner !== "draw") {
      this.#scores[winner]++;
    }
  }

  // スコアの写しを返す。受け取った側が書き換えても、元のスコアは変わらない
  get scores() {
    return { ...this.#scores };
  }

  // JSON.stringify() に渡すと、このメソッドの戻り値が文字列になる
  toJSON() {
    return this.scores;
  }
}

// ---- 効果音を鳴らすクラス ----
// ON/OFF の状態と、勝敗ごとの音の部品をまとめて持つ
class SoundEffects {
  #enabled;
  #sounds;

  constructor(enabled) {
    this.#enabled = enabled;
    // 勝敗を表す値（player・computer・draw）をキーにして、<audio> を探しておく
    this.#sounds = {
      player:   document.querySelector('[data-sound="player"]'),
      computer: document.querySelector('[data-sound="computer"]'),
      draw:     document.querySelector('[data-sound="draw"]'),
    };
  }

  get enabled() {
    return this.#enabled;
  }

  // sound.enabled = false のような代入で呼ばれる（セッター）。
  // OFF にしたら、鳴っている途中の音も止める
  set enabled(value) {
    this.#enabled = Boolean(value);
    if (!this.#enabled) {
      for (const audio of Object.values(this.#sounds)) {
        audio?.pause();
      }
    }
  }

  // 勝敗に合わせた音を鳴らす
  play(winner) {
    const audio = this.#sounds[winner];
    if (!this.#enabled || !audio) {
      return;
    }
    // 再生位置を先頭に戻し、続けて勝負したときも頭から鳴らす
    audio.currentTime = 0;
    // play() は、再生できなかったときに失敗を知らせる。受け止めて、ゲームは止めない
    audio.play().catch((error) => console.warn("効果音を再生できませんでした", error));
  }
}

// ---- localStorage の読み書き ----
// スコアと設定の両方で使うので、保存の名前（キー）を受け取る形にまとめる。
// 保存を拒否される環境（プライベートブラウズなど）でも、ゲームは止めない
const storage = {
  load(key) {
    try {
      const text = localStorage.getItem(key);
      return text === null ? null : JSON.parse(text);
    } catch (error) {
      console.warn(`${key} を読み込めませんでした`, error);
      return null;
    }
  },

  save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      console.warn(`${key} を保存できませんでした`, error);
    }
  },
};

// ---- 設定と状態 ----
// 保存がない初回は undefined !== false が true になり、効果音は ON で始まる
const settings = { sound: storage.load(SETTINGS_KEY)?.sound !== false };
const sound = new SoundEffects(settings.sound);

// 画面に映すデータを、すべてここに集める
const game = {
  // 保存がない・形が正しくないときは、0 対 0 から始める
  board: ScoreBoard.from(storage.load(SCORE_KEY)) ?? new ScoreBoard(),
  lastResult: null,  // 直前の勝負。{ playerHand, computerHand, winner }。勝負する前とリセットの後は null
};

// ---- 画面の部品を探す ----
// data-ui は表示する部品、data-action は操作する部品の目印。
const handButtons          = document.querySelectorAll("[data-hand]");
const playerScoreElement   = document.querySelector('[data-ui="player-score"]');
const computerScoreElement = document.querySelector('[data-ui="computer-score"]');
const resultElement        = document.querySelector('[data-ui="result"]');
const computerHandElement  = document.querySelector('[data-ui="computer-hand"]');
const soundButton          = document.querySelector('[data-action="toggle-sound"]');
const resetButton          = document.querySelector('[data-action="reset"]');

// コンピュータの手をランダムに選ぶ
function getComputerHand() {
  const choices = Object.keys(HANDS);  // ["guu", "choki", "paa"]
  const randomIndex = Math.floor(Math.random() * choices.length);
  return choices[randomIndex];
}

// 勝敗を判定する（"player"・"computer"・"draw" のどれかを返す）
function getWinner(player, computer) {
  if (player === computer) {
    return "draw";
  }
  // 自分の手が勝つ相手と、コンピュータの手が同じなら勝ち
  return HANDS[player].winsAgainst === computer ? "player" : "computer";
}

// ---- 描画：状態から画面を作る ----
// 画面を書き換えるのは、この関数だけ。どの操作の後でも、同じ状態なら同じ画面になる
function render() {
  const { player, computer } = game.board.scores;
  playerScoreElement.textContent   = player;
  computerScoreElement.textContent = computer;

  // 効果音のボタンが押された状態（ON）かどうかを、読み上げと CSS に伝える
  soundButton.setAttribute("aria-pressed", String(sound.enabled));

  // まだ勝負していないときは、最初の案内に戻す
  if (game.lastResult === null) {
    resultElement.textContent = "手を選んでください！";
    delete resultElement.dataset.winner;
    computerHandElement.textContent = "";
    return;
  }

  const { computerHand, winner } = game.lastResult;
  const { emoji, label } = HANDS[computerHand];
  resultElement.textContent = MESSAGES[winner];
  // CSS で勝ち・負け・引き分けの色を変えられるよう、状態を data 属性で渡す
  resultElement.dataset.winner = winner;
  computerHandElement.textContent = `コンピュータの手: ${emoji}（${label}）`;
}

// ---- 操作：状態を変えてから、保存し、描画する ----
// ボタンが押されたら 1 回勝負する
function playGame(event) {
  // currentTarget は「イベントを登録したボタン」を指す
  const playerHand   = event.currentTarget.dataset.hand;
  const computerHand = getComputerHand();
  const winner       = getWinner(playerHand, computerHand);

  game.board.add(winner);
  game.lastResult = { playerHand, computerHand, winner };
  storage.save(SCORE_KEY, game.board);
  sound.play(winner);
  render();
}

// 効果音の ON/OFF を切り替え、設定を保存する
function toggleSound() {
  sound.enabled = !sound.enabled;
  settings.sound = sound.enabled;
  storage.save(SETTINGS_KEY, settings);
  render();
}

// ゲームをリセットする
function resetGame() {
  game.board = new ScoreBoard();
  game.lastResult = null;
  storage.save(SCORE_KEY, game.board);
  render();
}

// ---- ボタンに処理をつなぐ ----
for (const button of handButtons) {
  button.addEventListener("click", playGame);
}
soundButton.addEventListener("click", toggleSound);
resetButton.addEventListener("click", resetGame);

// 最初の表示も状態から作り、画面と状態をそろえる
render();
