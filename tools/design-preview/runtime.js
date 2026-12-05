/*
 * Minimal stand-in for the Claude Design runtime (`support.js`), so the exported boards in
 * `design/project/*.dc.html` render locally as a visual reference. It understands only what the
 * export uses: a `DCLogic` component with state, `{{expr}}` bindings in text and attributes,
 * `<sc-if value>` and `<sc-for list as>`, and `on*` event bindings. Reference only — never shipped.
 */
(function () {
  'use strict';

  class DCLogic {
    constructor(props) {
      this.props = props || {};
      this.state = {};
    }
    setState(patch) {
      const next = typeof patch === 'function' ? patch(this.state) : patch;
      this.state = Object.assign({}, this.state, next);
      if (this.__render) this.__render();
    }
    renderVals() {
      return {};
    }
  }
  window.DCLogic = DCLogic;

  const BOOLEAN_PROPS = new Set(['checked', 'disabled', 'readonly', 'open', 'selected', 'hidden']);
  const ONLY = /^\s*\{\{([\s\S]+?)\}\}\s*$/;
  const ANY = /\{\{([\s\S]+?)\}\}/g;

  function evaluate(expr, scope) {
    try {
      // eslint-disable-next-line no-new-func
      return new Function('__s', 'with (__s) { return (' + expr + '); }')(scope);
    } catch (e) {
      return undefined;
    }
  }

  function interpolate(text, scope) {
    return text.replace(ANY, (_, expr) => {
      const v = evaluate(expr, scope);
      return v === undefined || v === null || v === false ? '' : String(v);
    });
  }

  function renderChildren(src, dst, scope) {
    for (const node of Array.from(src.childNodes)) renderNode(node, dst, scope);
  }

  function renderNode(node, dst, scope) {
    if (node.nodeType === Node.TEXT_NODE) {
      dst.appendChild(
        document.createTextNode(
          node.data.includes('{{') ? interpolate(node.data, scope) : node.data,
        ),
      );
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'sc-if') {
      const m = ONLY.exec(node.getAttribute('value') || '');
      if (m && evaluate(m[1], scope)) renderChildren(node, dst, scope);
      return;
    }
    if (tag === 'sc-for') {
      const m = ONLY.exec(node.getAttribute('list') || '');
      const list = m ? evaluate(m[1], scope) : [];
      const as = node.getAttribute('as') || 'item';
      (Array.isArray(list) ? list : []).forEach((item, index) => {
        const inner = Object.create(scope);
        inner[as] = item;
        inner.$index = index;
        renderChildren(node, dst, inner);
      });
      return;
    }
    const isSvg = node.namespaceURI === 'http://www.w3.org/2000/svg';
    const el = isSvg
      ? document.createElementNS(node.namespaceURI, node.tagName)
      : document.createElement(node.tagName);
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name;
      const value = attr.value;
      if (name.startsWith('hint-')) continue;
      if (!value.includes('{{')) {
        el.setAttribute(name, value);
        continue;
      }
      const only = ONLY.exec(value);
      if (/^on[a-z]/i.test(name)) {
        const fn = only ? evaluate(only[1], scope) : undefined;
        if (typeof fn === 'function') {
          let event = name.slice(2).toLowerCase();
          if (event === 'change' && /^(input|textarea)$/i.test(node.tagName)) {
            const type = (node.getAttribute('type') || 'text').toLowerCase();
            if (type !== 'checkbox' && type !== 'radio') event = 'input';
          }
          el.addEventListener(event, fn);
        }
        continue;
      }
      if (only && BOOLEAN_PROPS.has(name.toLowerCase())) {
        const v = evaluate(only[1], scope);
        if (v && v !== 'false') el.setAttribute(name, '');
        if (name.toLowerCase() === 'checked') el.checked = Boolean(v && v !== 'false');
        continue;
      }
      const text = only
        ? (() => {
            const v = evaluate(only[1], scope);
            return v === undefined || v === null ? '' : String(v);
          })()
        : interpolate(value, scope);
      el.setAttribute(name, text);
      if (name === 'value' && 'value' in el) el.value = text;
    }
    renderChildren(node.content || node, el, scope);
    dst.appendChild(el);
  }

  function boot() {
    if (!document.querySelector('meta[name=viewport]')) {
      // the boards are phone screens; the export omits the tag the apps' index.html has
      const meta = document.createElement('meta');
      meta.name = 'viewport';
      meta.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
      document.head.appendChild(meta);
    }
    const host = document.querySelector('x-dc');
    if (!host) return;
    const helmet = host.querySelector('helmet');
    if (helmet) {
      for (const child of Array.from(helmet.children)) document.head.appendChild(child);
      helmet.remove();
    }
    const template = document.createElement('div');
    while (host.firstChild) template.appendChild(host.firstChild);
    const script = document.querySelector('script[data-dc-script]');
    let props = {};
    let Component = DCLogic;
    if (script) {
      try {
        props = JSON.parse(script.getAttribute('data-props') || '{}');
      } catch (e) {
        props = {};
      }
      // eslint-disable-next-line no-new-func
      Component = new Function('DCLogic', script.textContent + '\n;return Component;')(DCLogic);
    }
    const instance = new Component(props);
    const root = document.createElement('div');
    host.appendChild(root);
    instance.__render = () => {
      const scope = Object.assign({}, instance.renderVals());
      const frag = document.createDocumentFragment();
      renderChildren(template, frag, scope);
      root.replaceChildren(frag);
    };
    instance.__render();
    if (typeof instance.componentDidMount === 'function') instance.componentDidMount();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
