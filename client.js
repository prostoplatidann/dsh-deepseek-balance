/**
 * DeepSeek balance chip: shows the remaining Platform wallet balance beside the
 * sidebar's New chat button. The Host account service owns the read; this module
 * only renders and refreshes it.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-deepseek-balance',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const Fragment = React.Fragment;

    const NS = 'deepseek-balance';
    /** Ignore passive refreshes that arrive within this window. */
    const REFRESH_MIN_MS = 15000;
    const SYMBOLS = { CNY: '¥', USD: '$' };

    const LOCALES = {
      en: {
        label: 'DeepSeek balance',
        refreshHint: 'Click to refresh',
        recharge: 'Topped-up balance',
        bonus: 'Granted balance',
        loading: 'Loading balance',
        failed: 'Balance unavailable',
      },
      ru: {
        label: 'Баланс DeepSeek',
        refreshHint: 'Нажмите, чтобы обновить',
        recharge: 'Пополненный баланс',
        bonus: 'Предоставленный баланс',
        loading: 'Загрузка баланса',
        failed: 'Не удалось получить баланс',
      },
      zh: {
        label: 'DeepSeek 余额',
        refreshHint: '点击刷新',
        recharge: '充值余额',
        bonus: '赠送余额',
        loading: '正在读取余额',
        failed: '无法获取余额',
      },
      ja: {
        label: 'DeepSeek 残高',
        refreshHint: 'クリックで更新',
        recharge: 'チャージ残高',
        bonus: 'ボーナス残高',
        loading: '残高を読み込み中',
        failed: '残高を取得できません',
      },
      es: {
        label: 'Saldo de DeepSeek',
        refreshHint: 'Haz clic para actualizar',
        recharge: 'Recarga',
        bonus: 'Bono',
        loading: 'Cargando saldo',
        failed: 'Saldo no disponible',
      },
      fr: {
        label: 'Solde DeepSeek',
        refreshHint: 'Cliquez pour actualiser',
        recharge: 'Rechargement',
        bonus: 'Bonus',
        loading: 'Chargement du solde',
        failed: 'Solde indisponible',
      },
      de: {
        label: 'DeepSeek-Guthaben',
        refreshHint: 'Zum Aktualisieren klicken',
        recharge: 'Aufladung',
        bonus: 'Bonus',
        loading: 'Guthaben wird geladen',
        failed: 'Guthaben nicht verfügbar',
      },
      pt: {
        label: 'Saldo do DeepSeek',
        refreshHint: 'Clique para atualizar',
        recharge: 'Recarga',
        bonus: 'Bônus',
        loading: 'Carregando saldo',
        failed: 'Saldo indisponível',
      },
    };

    const CSS = [
      '.dshBalChip{flex:none;display:inline-flex;align-items:center;gap:6px;height:32px;margin:0;padding:0 9px;',
      'box-sizing:border-box;border:0.5px solid var(--dsw-alias-border-l3);border-radius:9999px;background:transparent;',
      'color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;font-weight:500;line-height:16px;',
      'font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer;transition:background .15s ease,color .15s ease}',
      '@media (hover:hover){.dshBalChip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.dshBalChip:focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:1px}',
      '.dshBalChip[data-state=failed]{color:var(--dsw-alias-label-tertiary)}',
      '.dshBalGlyph{flex:none;display:block;color:var(--dsw-alias-label-tertiary);transition:color .15s ease}',
      '.dshBalChip:hover .dshBalGlyph{color:var(--dsw-alias-label-primary)}',
      '.dshBalAmount{max-width:140px;overflow:hidden;text-overflow:ellipsis}',
    ].join('');

    /** Build decimal text the way the account settings page formats a wallet, without the symbol. */
    function formatNumber(raw) {
      const value = Number(raw);
      if (!Number.isFinite(value)) return '—';
      if (value === 0) return '0.00';
      if (value < 0) return '-' + (value > -0.01 ? '0.01' : fixed(Math.abs(value)));
      if (value < 0.01) return '<0.01';
      return fixed(value);
    }

    /** Amount text with its currency symbol, or the ISO code when the symbol is unknown. */
    function formatAmount(currency, raw) {
      const prefix = SYMBOLS[currency] === undefined ? currency + ' ' : SYMBOLS[currency];
      return prefix + formatNumber(raw);
    }

    /** Round down to cents and group thousands, like the host's balance formatter. */
    function fixed(value) {
      const text = (Math.floor(value * 100) / 100).toFixed(2);
      const parts = text.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return parts.join('.');
    }

    /** The account call's client identity: the Host turns it into Platform headers. */
    function clientMetadata(locale) {
      let version = '';
      try {
        if (typeof process !== 'undefined' && process.env && process.env.DSH_CLIENT_VERSION) {
          version = process.env.DSH_CLIENT_VERSION;
        }
      } catch (ignored) {
        version = '';
      }
      return {
        version: version || '0.0.0-balance-plugin',
        locale,
        timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
      };
    }

    /**
     * Wallet balances plus the state of the last read.
     * @param read - one account balance query.
     */
    function createBalanceStore(read) {
      let state = { status: 'idle', wallets: null, bonusWallets: null, busy: false };
      const listeners = new Set();
      let request = null;
      let lastReadAt = 0;

      function publish(next) {
        state = next;
        for (const listener of listeners) listener();
      }

      function load(force) {
        if (request !== null) return request;
        const now = Date.now();
        if (force !== true && state.status !== 'idle' && now - lastReadAt < REFRESH_MIN_MS) return Promise.resolve();
        lastReadAt = now;
        publish({ ...state, busy: true });
        request = Promise.resolve()
          .then(read)
          .then((value) => {
            request = null;
            if (value === null || value === undefined) {
              publish({ status: 'signed-out', wallets: null, bonusWallets: null, busy: false });
              return;
            }
            if (value.status === 'ready') {
              publish({ status: 'ready', wallets: value.value, bonusWallets: value.bonusWallets, busy: false });
              return;
            }
            publish({ status: 'failed', wallets: state.wallets, bonusWallets: state.bonusWallets, busy: false });
          }, (error) => {
            request = null;
            console.warn('[deepseek-balance] balance read failed:', error);
            publish({ status: 'failed', wallets: state.wallets, bonusWallets: state.bonusWallets, busy: false });
          });
        return request;
      }

      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
        load,
      };
    }

    /**
     * Sum both wallet lists per currency: the topped-up and the granted balance
     * are separate wallets, and Platform may report them in different currencies.
     * @param state - latest store state.
     * @returns one entry per reported currency, in report order.
     */
    function walletGroups(state) {
      const groups = new Map();
      const add = (list, key) => {
        for (const wallet of list || []) {
          if (wallet === null || typeof wallet !== 'object' || typeof wallet.currency !== 'string') continue;
          const value = Number(wallet.balance);
          if (!Number.isFinite(value)) continue;
          const group = groups.get(wallet.currency) || { currency: wallet.currency, recharge: 0, bonus: 0 };
          group[key] += value;
          groups.set(wallet.currency, group);
        }
      };
      add(state.wallets, 'recharge');
      add(state.bonusWallets, 'bonus');
      return Array.from(groups.values());
    }

    /** The currency carrying the most money, so a funded wallet is never hidden behind an empty one. */
    function primaryGroup(groups) {
      let best = groups[0];
      for (const group of groups) {
        if (Math.abs(group.recharge + group.bonus) > Math.abs(best.recharge + best.bonus)) best = group;
      }
      return best;
    }

    /** The coin mark that ties the chip to the plugin icon. */
    function CoinGlyph() {
      return h('svg', {
        className: 'dshBalGlyph',
        viewBox: '0 0 36 36',
        width: 13,
        height: 13,
        fill: 'none',
        'aria-hidden': true,
      },
      h('circle', { cx: 18, cy: 18, r: 13, stroke: 'currentColor', strokeWidth: 2.6 }),
      h('path', {
        d: 'M13.4 11.4 18 17l4.6-5.6',
        stroke: 'currentColor',
        strokeWidth: 2.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }),
      h('path', { d: 'M18 17v7.2', stroke: 'currentColor', strokeWidth: 2.6, strokeLinecap: 'round' }),
      h('path', { d: 'M14.2 19.5h7.6M14.2 22.1h7.6', stroke: 'currentColor', strokeWidth: 2.6, strokeLinecap: 'round' }));
    }

    /**
     * Render the New chat row with the balance chip beside it.
     * @param props - slot props: the row's children, the wide flag, the locale seat, and the store.
     * @returns the untouched row while collapsed or signed out, else the row plus the chip.
     */
    function BalanceChip(props) {
      const { children, wide, store, useRemoteAccess } = props;
      const t = typeof props.t === 'function' ? props.t : key => (LOCALES.en[key] || key);
      const allowed = useRemoteAccess('account/getBalance');
      const [, setRevision] = React.useState(0);

      React.useEffect(() => store.subscribe(() => setRevision(value => value + 1)), [store]);
      React.useEffect(() => {
        if (wide && allowed) void store.load(false);
      }, [allowed, store, wide]);
      React.useEffect(() => {
        if (!wide) return undefined;
        const refresh = () => { if (allowed) void store.load(false); };
        window.addEventListener('focus', refresh);
        return () => { window.removeEventListener('focus', refresh); };
      }, [allowed, store, wide]);

      if (!wide || !allowed) return children;

      const state = store.getSnapshot();
      const groups = walletGroups(state);
      // A signed-out account, or one whose wallets are empty, has no balance to
      // show; every other state keeps a stable chip so the row does not shift
      // while the first read settles.
      if (state.status === 'signed-out' || (state.status === 'ready' && groups.length === 0)) return children;

      const hasValue = groups.length > 0;
      const ready = state.status === 'ready' && hasValue;
      const failed = state.status === 'failed';
      const stale = failed && hasValue;
      const primary = hasValue ? primaryGroup(groups) : null;
      // Show every currency that actually holds money, largest first; fall back
      // to the primary wallet when all of them are empty.
      const funded = hasValue
        ? groups
          .filter(group => group.recharge + group.bonus !== 0)
          .sort((left, right) => Math.abs(right.recharge + right.bonus) - Math.abs(left.recharge + left.bonus))
        : [];
      const shown = funded.length > 0 ? funded.slice(0, 2) : (primary === null ? [] : [primary]);
      const total = shown.map(group => formatAmount(group.currency, group.recharge + group.bonus)).join(' · ');
      const amount = hasValue ? total : (failed ? '—' : '…');

      const breakdown = hasValue
        ? [primary, ...groups.filter(group => group !== primary)]
          .map(group => t('recharge') + ' ' + formatAmount(group.currency, group.recharge) + ' · '
            + t('bonus') + ' ' + formatAmount(group.currency, group.bonus))
          .join(' · ')
        : '';
      const label = hasValue
        ? t('label') + ': ' + total + (stale ? ' · ' + t('failed') : '')
        : failed ? t('label') + ': ' + t('failed') : t('label') + ': ' + t('loading');
      const title = (hasValue ? breakdown + ' · ' : '')
        + (stale || (failed && !hasValue) ? t('failed') + ' · ' : '')
        + t('refreshHint');

      return h(Fragment, null,
        h('style', { key: 'style' }, CSS),
        children,
        h('button', {
          key: 'chip',
          type: 'button',
          className: 'dshBalChip',
          title,
          'aria-label': label,
          'aria-busy': state.busy ? 'true' : undefined,
          'data-state': stale || (failed && !hasValue) ? 'failed' : (ready ? 'ready' : 'loading'),
          onClick: () => { void store.load(true); },
        },
        h(CoinGlyph, { key: 'glyph' }),
        h('span', { key: 'amount', className: 'dshBalAmount' }, amount)));
    }

    const inject = ['slots', 'locale', 'remote', 'remote.account'];

    /** Register the locale dictionaries and the New chat row decoration. */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, LOCALES), 'deepseek-balance: dictionaries');
      const store = createBalanceStore(async () => {
        const result = await ctx.remote.account.getBalance(
          clientMetadata(ctx.locale.getSnapshot().active),
        );
        if (result === null || result === undefined || result.ok !== true) {
          throw new Error('account balance request refused');
        }
        return result.value;
      });

      ctx.slots.inject('sidebar.session.action', () => ctx.slots.register({
        name: 'sidebar.session.action',
        id: 'deepseek-balance',
        order: 50,
        locale: NS,
        inject: () => ({ store }),
      }, BalanceChip));

      ctx.effect(() => {
        const disposers = [
          ctx.on('account-ui/refresh', () => store.load(false)),
          ctx.on('account-ui/change', () => store.load(false)),
        ];
        return () => { for (const dispose of disposers) dispose(); };
      }, 'deepseek-balance: account events');
    }

    return { inject, apply };
  },
});
