/**
 * The plugin's stylesheet, installed as one `<style>` element and removed with
 * its effect when the entry unloads. Class names are prefixed `dsh-sd-`, and the
 * tokens are the host's theme tokens, so the row and the dialog follow the
 * shipped menu and modal in light and dark themes.
 */
const RULES: readonly string[] = [
  /* Menu row: geometry and treatment copied from the shipped menu row. */
  '.dsh-sd-wrap{position:relative}',
  '.dsh-sd-separator{height:.5px;margin:3px 8px;background:var(--dsw-alias-border-l2)}',
  '.dsh-sd-row{display:flex;align-items:center;gap:6px;width:100%;min-height:34px;',
  'padding:6px 8px;border:none;border-radius:var(--dsw-radius-md);background:transparent;',
  'cursor:pointer;font-family:inherit;font-size:13px;line-height:20px;text-align:left;',
  'color:var(--dsw-alias-state-error-primary)}',
  '.dsh-sd-row:hover,.dsh-sd-row:focus-visible{',
  'background:var(--dsw-alias-interactive-bg-hover-danger);outline:none}',
  '.dsh-sd-icon{display:inline-flex;flex:none;width:14px;height:14px;align-items:center;justify-content:center}',
  '.dsh-sd-icon svg{width:14px;height:14px}',
  '.dsh-sd-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  /* Dialog: the shipped modal's mask, card, header, and footer metrics. */
  '.dsh-sd-layer{pointer-events:auto;position:fixed;inset:0;z-index:1000;display:flex;',
  'align-items:center;justify-content:center;padding:24px}',
  '.dsh-sd-mask{position:absolute;inset:0;background:var(--dsw-alias-bg-mask-1);',
  'backdrop-filter:var(--dsw-mask-blur)}',
  '.dsh-sd-dialog{box-sizing:border-box;position:relative;z-index:1;display:flex;flex-direction:column;',
  'gap:20px;width:min(380px,100%);padding:0 0 24px;overflow:hidden;',
  'border-radius:var(--dsw-radius-panel);background:var(--dsw-alias-bg-layer-2);',
  'box-shadow:var(--dsw-elevation-prominent)}',
  '.dsh-sd-dialog:focus{outline:none}',
  '.dsh-sd-header{display:flex;align-items:center;justify-content:space-between;',
  'gap:8px;padding:22px 14px 12px 24px}',
  '.dsh-sd-title{margin:0;font-size:16px;line-height:24px;font-weight:500;',
  'color:var(--dsw-alias-label-primary)}',
  '.dsh-sd-close{flex:none;display:inline-flex;align-items:center;justify-content:center;',
  'width:28px;height:28px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;',
  'cursor:pointer;color:var(--dsw-alias-label-secondary)}',
  '.dsh-sd-close:hover{background:var(--dsw-alias-interactive-bg-hover)}',
  '.dsh-sd-description{margin:0;padding:0 24px;font-size:14px;line-height:22px;',
  'color:var(--dsw-alias-label-primary)}',
  '.dsh-sd-body{display:flex;flex-direction:column;min-width:0;margin-top:20px;padding:0 24px}',
  '.dsh-sd-status{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
  '.dsh-sd-problem{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}',
  '.dsh-sd-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:0 24px}',
  '.dsh-sd-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;',
  'gap:4px;height:36px;padding:0 14px;border:.5px solid transparent;',
  'border-radius:var(--dsw-radius-md);background:transparent;cursor:pointer;',
  'font-family:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);',
  'box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3)}',
  '.dsh-sd-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
  '.dsh-sd-button:disabled{cursor:not-allowed;opacity:.4}',
  '.dsh-sd-button--danger:not(:disabled){color:var(--dsw-alias-state-error-primary)}',
]

/** The complete stylesheet text. */
export const STYLES: string = RULES.join('')
