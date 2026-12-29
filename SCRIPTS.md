# 兔子镜 · 脚本接口说明

3.60.0 起，兔子镜的长文本可以接酒馆助手的脚本。脚本照常写、照常导入，加上下面这几行就接上了。

只在用户用副 API 写兔子镜时有用，也只管副 API 写的长文本。用户用跟随正文时不叫 `onStory`，设置里也没有「长文本用脚本」这一行。

## 能做什么

- 一篇长文本写好、打开时，拿到标题和每一段的字。
- 在某一段后面挂一个小标记，点开是脚本自己的内容。翻页、全屏、换字号时标记的位置由兔子镜管。
- 让模型写这一篇的时候，顺手多写一段给脚本用。和长文本是同一次请求，不另外花次数。

现在只有长文本有接口。以后加别的，已经写好的脚本不用改。

## 接上

```js
const host = window.parent;
const api = host.RabbitMirrorAPI ?? await new Promise(done => {
  host.addEventListener('rabbitmirror:api-ready', () => done(host.RabbitMirrorAPI), { once: true });
});

const link = api.scripts.connect({
  id: 'unsaid',
  name: '没说出口的',
  note: '每篇挂两三句心里话',
  ask: '挑故事里的 2 到 4 段，替那一段里的人写一句当时没说出口的话。一行一条，写成：那一段开头的十来个字|那句话',
  onStory(story) {
    for (const line of story.reply.split('\n')) {
      const [quote, words] = line.split('|');
      if (!words) continue;
      story.hang(story.find(quote), {
        text: '…',
        title: '没说出口的',
        open(box) { box.textContent = words; },
      });
    }
  },
});

$(window).on('pagehide', () => link.disconnect());
```

## connect 里写什么

- `id`：脚本的编号，小写英文、数字、下划线、短横线，2 到 40 个字。别和其他脚本一样。
- `name`：用户看到的名字，最多 16 个字。
- `note`：可以不写。名字底下的一句说明，最多 40 个字。
- `ask`：可以不写。要模型顺手写的那一段的要求，最多 4000 个字。也可以写成函数（能用 async），每次写长文本以前叫一次，返回这一次的要求；返回空的，这一次就不写。
- `onStory(story)`：一篇长文本摆好的时候叫。

返回 `{ disconnect() }`，脚本要走的时候叫一下。同一个 `id` 再接一次，会换成新的。

## story 里有什么

- `key`：这一篇的记号。同一篇再打开还是同一个，脚本要存东西就照它存。
- `floor`：在第几楼，从 0 数。
- `title`：标题。
- `paragraphs`：每一段的字，先后照书里的。
- `text`：整篇，段和段之间隔一个换行。
- `reply`：模型照 `ask` 写回来的那一段。模型用 `<p>`、`<br>` 隔开的行换成了换行（`ask` 里自己写着这些标签的不换），别的原样给。没写 `ask`、没写成、以前写的文章，都是空的。
- `find(几个字)`：这几个字在第几段，从 0 数；找不到是 -1。标点、空格不一样也认得。
- `hang(第几段, { text, title, open })`：在这一段后面挂一个小标记。`text` 是标记上的字，最多 12 个；`title` 是点开以后上面的标题；`open(box, { close })` 在点开时叫，往 `box` 里放自己的内容，能用 async。不写 `open` 就只是一个标记，点不开。返回 `{ set({ text, title }), remove() }`；第几段是 -1 时什么都不挂，返回 null。
- `clear()`：拿掉自己在这一篇挂的全部。

## 要留意的

- 同一篇会叫不止一次 `onStory`：再打开、续写以后都会。每次照样挂就行，旧的已经拿掉了。要等很久、要花钱才得来的结果，照 `story.key` 存起来。
- 找段落用原话，不要让模型数第几段，它数不准。
- `ask` 只写要什么就好，写在哪里、怎么收尾由兔子镜跟模型说。一行一条、用 | 隔开比 JSON 稳：写到一半断了，前面几行还能用。
- `box` 是单独的一层，里面写的样式不影响书，书的样式也不影响它。可以用这几个颜色：`var(--ink)` 字，`var(--mute)` 浅一点的字，`var(--accent)` 主色，`var(--line)` 线，`var(--card)` 卡片底。
- 收藏夹和快拍里不叫 `onStory`。跟随正文写的长文本也不叫。
- 脚本出错不影响看故事，用户在「长文本用脚本」那一页看得到是哪一个。

## 不改脚本，直接勾上用

设置「长文本用脚本」会列出酒馆助手里的脚本，用户勾上，兔子镜就另开一份，让它看到的最后一楼正文就是这一篇长文本（副 API 写的才开）。它在段落里加的东西会带进书里，点了也有反应。没勾上的脚本直接加在酒馆那条回复上的东西，不进书。绑在世界书里的脚本，要在酒馆助手里开着才列得出来。这些照常能用：

- 听 `CHARACTER_MESSAGE_RENDERED`、`MESSAGE_RECEIVED`、`GENERATION_ENDED`。
- `getChatMessages`、`getLastMessageId`、`retrieveDisplayedMessage`，在 `window.parent.document` 或 `$` 里找 `#chat`、`.mes`、`.mes_text`。
- `injectPrompts` 加的要求会接进写长文本的那一次请求，模型写回来的在这一楼原文的最后。
- 聊天变量、消息变量，跟着这一篇存。
- `generate`、`generateRaw`，还有用 `fetch`、`XMLHttpRequest`、`$.ajax` 发出去的请求，要用户允许。同一篇问过的会记住，再打开直接给上次的回话；用户点了写着「重新」「换一批」「刷新」这种字的钮，才真的再问一遍。

靠预设、世界书里的条目让模型写那一段的，这里读不到那一条：改用 `injectPrompts` 加，或者照上面接。

不会做的：改聊天记录和正文，改世界书、预设、酒馆的设置，发消息、换下一条回复、刷新网页。用到 `window.top` 的地方，写成 `window.parent`。
