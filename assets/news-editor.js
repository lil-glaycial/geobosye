"use strict";
(() => {
  const imagePath = (value) => {
    let path = String(value || "").trim();
    if (/^https?:\/\//i.test(path)) {
      try {
        const url = new URL(path);
        if (url.origin !== location.origin || url.search || url.hash) return "";
        path = url.pathname;
      } catch {
        return "";
      }
    }
    return /^\/?(?:assets|uploads)\/[a-zA-Z0-9_.-]+$/.test(path)
      ? "/" + path.replace(/^\//, "")
      : "";
  };
  const safeLink = (value) => {
    const url = String(value || "").trim();
    if (/[\\\u0000-\u001f\u007f]/.test(url)) return "";
    if (/^(\/(?!\/)|#)/.test(url)) return url;
    if (/^(https?:\/\/|mailto:|tel:)/i.test(url)) return url;
    return "";
  };
  function sanitizeHtml(html) {
    const source = document.createElement("template");
    source.innerHTML = String(html || "");
    const output = document.createElement("div");
    let blockedImages = 0;
    const allowed = new Set([
      "P",
      "DIV",
      "SPAN",
      "BR",
      "H1",
      "H2",
      "H3",
      "H4",
      "H5",
      "H6",
      "STRONG",
      "B",
      "EM",
      "I",
      "U",
      "S",
      "BLOCKQUOTE",
      "UL",
      "OL",
      "LI",
      "A",
      "IMG",
    ]);
    const discarded = new Set([
      "SCRIPT",
      "STYLE",
      "IFRAME",
      "OBJECT",
      "EMBED",
      "SVG",
      "MATH",
      "FORM",
      "INPUT",
      "BUTTON",
      "TEXTAREA",
      "SELECT",
      "VIDEO",
      "AUDIO",
      "LINK",
      "META",
    ]);
    const visit = (node, parent) => {
      if (node.nodeType === Node.TEXT_NODE) {
        parent.appendChild(document.createTextNode(node.textContent));
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || discarded.has(node.tagName))
        return;
      if (node.tagName === "TR") {
        const row = document.createElement("p");
        [...node.children].forEach((cell, index) => {
          if (index) row.appendChild(document.createTextNode(" | "));
          for (const child of cell.childNodes) visit(child, row);
        });
        parent.appendChild(row);
        return;
      }
      if (!allowed.has(node.tagName)) {
        for (const child of node.childNodes) visit(child, parent);
        return;
      }
      if (node.tagName === "IMG") {
        const src = imagePath(node.getAttribute("src"));
        if (!src) {
          blockedImages++;
          return;
        }
        const image = document.createElement("img");
        image.setAttribute("src", src);
        image.setAttribute(
          "alt",
          (node.getAttribute("alt") || "").slice(0, 80),
        );
        parent.appendChild(image);
        return;
      }
      const element = document.createElement(node.tagName.toLowerCase());
      if (node.tagName === "A") {
        const href = safeLink(node.getAttribute("href"));
        if (href) element.setAttribute("href", href);
      }
      const classes = [...node.classList].filter((value) =>
        /^(ql-align-(center|right|justify)|ql-indent-[1-8])$/.test(value),
      );
      if (classes.length) element.className = classes.join(" ");
      if (["left", "center", "right", "justify"].includes(node.style.textAlign))
        element.style.textAlign = node.style.textAlign;
      if (
        node.tagName === "LI" &&
        ["ordered", "bullet"].includes(node.getAttribute("data-list"))
      )
        element.setAttribute("data-list", node.getAttribute("data-list"));
      for (const child of node.childNodes) visit(child, element);
      parent.appendChild(element);
    };
    for (const node of source.content.childNodes) visit(node, output);
    return { html: output.innerHTML, blockedImages };
  }
  function toolbarHtml() {
    return `<div id="newsRichToolbar" class="news-rich-toolbar" aria-label="正文排版工具栏"><span class="ql-formats"><select class="ql-header" title="段落样式" aria-label="段落样式"><option value="" selected>正文</option><option value="2">二级标题</option><option value="3">三级标题</option><option value="4">四级标题</option></select></span><span class="ql-formats"><button type="button" class="ql-bold" title="加粗" aria-label="加粗"></button><button type="button" class="ql-italic" title="斜体" aria-label="斜体"></button><button type="button" class="ql-underline" title="下划线" aria-label="下划线"></button></span><span class="ql-formats"><button type="button" class="ql-list" value="ordered" title="编号列表" aria-label="编号列表"></button><button type="button" class="ql-list" value="bullet" title="项目列表" aria-label="项目列表"></button><button type="button" class="ql-blockquote" title="引用" aria-label="引用"></button><select class="ql-align" title="文字对齐" aria-label="文字对齐"><option selected>左对齐</option><option value="center">居中</option><option value="right">右对齐</option><option value="justify">两端对齐</option></select></span><span class="ql-formats"><button type="button" class="ql-link" title="插入或修改链接" aria-label="插入或修改链接"></button><button type="button" class="ql-clean" title="清除格式" aria-label="清除格式"></button></span><span class="ql-formats"><button type="button" class="ql-undo" title="撤销" aria-label="撤销">撤销</button><button type="button" class="ql-redo" title="重做" aria-label="重做">重做</button></span></div>`;
  }
  function create({
    container,
    toolbar,
    input,
    html,
    readOnly,
    limit,
    onChange,
    onMessage,
    onUpload,
  }) {
    if (!window.Quill)
      throw new Error("富文本编辑器未加载，请刷新后台后重试。");
    const Delta = window.Quill.import("delta");
    const cleanDelta = (delta) => {
      const result = new Delta();
      for (const operation of delta.ops || []) {
        let insert = operation.insert;
        if (typeof insert !== "string") {
          const src = imagePath(insert?.image);
          if (!src) continue;
          insert = { image: src };
        }
        const attributes = {};
        for (const [key, value] of Object.entries(operation.attributes || {})) {
          if (
            ["bold", "italic", "underline", "blockquote"].includes(key) &&
            value === true
          )
            attributes[key] = true;
          if (
            key === "alt" &&
            typeof insert === "object" &&
            typeof value === "string"
          )
            attributes.alt = value.slice(0, 80);
          if (key === "link" && safeLink(value))
            attributes.link = safeLink(value);
          if (
            key === "header" &&
            Number.isInteger(value) &&
            value >= 1 &&
            value <= 6
          )
            attributes.header = value;
          if (key === "list" && ["ordered", "bullet"].includes(value))
            attributes.list = value;
          if (key === "align" && ["center", "right", "justify"].includes(value))
            attributes.align = value;
          if (
            key === "indent" &&
            Number.isInteger(value) &&
            value >= 1 &&
            value <= 8
          )
            attributes.indent = value;
        }
        result.insert(insert, attributes);
      }
      return result;
    };
    const quill = new window.Quill(container, {
      theme: "snow",
      readOnly,
      placeholder: "在这里撰写资讯，可直接排版或粘贴图文…",
      formats: [
        "header",
        "bold",
        "italic",
        "underline",
        "list",
        "blockquote",
        "align",
        "indent",
        "link",
        "image",
      ],
      modules: {
        toolbar: readOnly
          ? false
          : {
              container: toolbar,
              handlers: {
                undo() {
                  this.quill.history.undo();
                },
                redo() {
                  this.quill.history.redo();
                },
              },
            },
        history: { delay: 600, maxStack: 80, userOnly: true },
        clipboard: {
          matchers: [
            ["SCRIPT,STYLE,IFRAME,OBJECT,EMBED,SVG,MATH", () => new Delta()],
            [
              "IMG",
              (node, delta) =>
                imagePath(node.getAttribute("src"))
                  ? cleanDelta(delta)
                  : new Delta(),
            ],
            [Node.ELEMENT_NODE, (_node, delta) => cleanDelta(delta)],
          ],
        },
      },
    });
    quill.root.setAttribute("aria-label", "资讯正文");
    quill.root.setAttribute("aria-describedby", "newsBodyHelp newsImageStatus");
    quill.root.setAttribute("aria-multiline", "true");
    quill.root.setAttribute("role", "textbox");
    const initial = sanitizeHtml(html);
    quill.setContents(
      cleanDelta(quill.clipboard.convert({ html: initial.html, text: "" })),
      "silent",
    );
    quill.history.clear();
    let range = { index: 0, length: 0 },
      enabled = !readOnly,
      reverting = false,
      previous = quill.getContents();
    const getHtml = () => {
      const value =
        quill.getText().trim() || quill.root.querySelector("img")
          ? quill.getSemanticHTML()
          : "";
      input.value = value;
      return value;
    };
    let previousLength = getHtml().length;
    const selection = () => {
      const current = quill.getSelection();
      const saved = current || range;
      return {
        index: Math.min(saved.index, Math.max(0, quill.getLength() - 1)),
        length: saved.length,
      };
    };
    quill.on("selection-change", (value) => {
      if (value) range = { index: value.index, length: value.length };
    });
    quill.on("text-change", (_delta, _old, source) => {
      if (reverting) return;
      const length = getHtml().length;
      if (length > limit && length > previousLength) {
        reverting = true;
        quill.setContents(previous, "silent");
        quill.setSelection(
          Math.min(range.index, quill.getLength() - 1),
          0,
          "silent",
        );
        reverting = false;
        getHtml();
        quill.history.clear();
        onMessage(
          "正文排版后超过 30,000 字符上限，已保留修改前内容，请精简后再试。",
          true,
        );
        return;
      }
      previous = quill.getContents();
      previousLength = length;
      onChange({ html: input.value, source });
    });
    function insertClipboard(data, target) {
      const cleaned = sanitizeHtml(data.getData("text/html"));
      const delta = cleanDelta(
        quill.clipboard.convert({
          html: cleaned.html,
          text: data.getData("text/plain"),
        }),
      );
      if (delta.length()) {
        quill.history.cutoff();
        quill.updateContents(
          new Delta().retain(target.index).delete(target.length).concat(delta),
          "user",
        );
        quill.setSelection(
          Math.min(target.index + delta.length(), quill.getLength() - 1),
          0,
          "silent",
        );
        quill.history.cutoff();
      }
      if (cleaned.blockedImages)
        onMessage(
          `已保留文字排版，${cleaned.blockedImages} 张外部或内嵌图片未插入。请使用上传图片或粘贴图片文件。`,
          true,
        );
    }
    function captureTransfer(event, data, drop = false) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!enabled || !data) return;
      if (drop) {
        const native = document.caretRangeFromPoint?.(
          event.clientX,
          event.clientY,
        );
        if (native && quill.root.contains(native.startContainer)) {
          const nativeSelection = window.getSelection();
          nativeSelection.removeAllRanges();
          nativeSelection.addRange(native);
        }
      }
      const target = selection();
      const files = [...(data.items || [])]
        .filter((item) => item.kind === "file")
        .map((item) => item.getAsFile())
        .filter(Boolean);
      if (!files.length && data.files?.length) files.push(...data.files);
      if (files.length) onUpload(files, target, !drop);
      else insertClipboard(data, target);
    }
    quill.root.addEventListener(
      "paste",
      (event) => captureTransfer(event, event.clipboardData),
      true,
    );
    quill.root.addEventListener(
      "drop",
      (event) => captureTransfer(event, event.dataTransfer, true),
      true,
    );
    quill.root.addEventListener(
      "dragover",
      (event) => event.preventDefault(),
      true,
    );
    if (readOnly) toolbar.hidden = true;
    if (initial.blockedImages)
      onMessage("已忽略非本站图片，请上传图片后插入正文。", true);
    return {
      quill,
      getHtml,
      selection,
      focus() {
        quill.focus();
      },
      enable(value) {
        enabled = value && !readOnly;
        quill.enable(enabled);
        toolbar.querySelectorAll("button,select").forEach((control) => {
          control.disabled = !enabled;
        });
        toolbar.classList.toggle("is-disabled", !enabled);
      },
      canInsertImages(images) {
        return getHtml().length + images.length * 180 <= limit;
      },
      insertImages(images, target) {
        const sanitized = images.map((image) => ({
          url: imagePath(image.url),
          name: image.name,
        }));
        if (sanitized.some((image) => !image.url))
          throw new Error("图片地址无效，请重新选择本站图片。");
        if (!this.canInsertImages(images))
          throw new Error(
            "插入图片后正文可能超过 30,000 字符，请先精简正文；已上传图片仍保存在图库。",
          );
        const before = quill.getContents();
        let change = new Delta().retain(target.index).delete(target.length);
        let count = 0;
        if (target.index > 0 && quill.getText(target.index - 1, 1) !== "\n") {
          change = change.insert("\n");
          count++;
        }
        for (const image of sanitized) {
          change = change
            .insert(
              { image: image.url },
              { alt: String(image.name || "正文图片").slice(0, 80) },
            )
            .insert("\n");
          count += 2;
        }
        quill.history.cutoff();
        // Uploads temporarily lock the editor. Keep this insertion in user history.
        if (!enabled) quill.enable(true);
        try {
          quill.updateContents(change, "user");
        } finally {
          if (!enabled) quill.enable(false);
        }
        if (quill.getContents().diff(before).length() === 0)
          throw new Error("正文长度超出限制，未插入图片，请先精简正文。");
        quill.setSelection(
          Math.min(target.index + count, quill.getLength() - 1),
          0,
          "silent",
        );
        quill.history.cutoff();
        if (enabled) this.focus();
        return getHtml();
      },
    };
  }
  window.BosyeNewsEditor = { create, toolbarHtml, imagePath };
})();
