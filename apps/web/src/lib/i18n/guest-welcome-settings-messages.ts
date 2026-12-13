import type { UILanguage } from '@/lib/i18n';

export type GuestWelcomeSettingsCopy = {
  title: string;
  subtitle: string;
  sectionSwitchMode: string;
  enabledLabel: string;
  enabledDesc: string;
  modeTemplateTitle: string;
  modeTemplateDesc: string;
  modePosterTitle: string;
  modePosterDesc: string;
  sectionPoster: string;
  removePoster: string;
  uploadingPoster: string;
  choosePoster: string;
  posterHint: string;
  sectionHero: string;
  headlineLabel: string;
  subtitleLabel: string;
  introLabel: string;
  sectionBuffets: string;
  syncedBadge: string;
  emptyBuffets: string;
  syncedColumnsCount: string;
  childRuleLabel: string;
  childFreeLabel: string;
  sectionLegendCta: string;
  showLegendLabel: string;
  showLegendDesc: string;
  legendTitleLabel: string;
  legendBodyLabel: string;
  footnoteLabel: string;
  ctaLabel: string;
  saveBtn: string;
  saveOk: string;
  saveFail: string;
  posterUploaded: string;
  posterRemoved: string;
  posterTooLarge: string;
  posterUploadFail: string;
  previewLabel: string;
};

const ZH: GuestWelcomeSettingsCopy = {
  title: '客人扫码欢迎页设置',
  subtitle: '启用后直接替代客人首次扫码看到的 4 步引导弹窗，支持直接上传海报或使用自助餐实时价格模板。',
  sectionSwitchMode: '1. 总开关与展示模式',
  enabledLabel: '启用自定义欢迎页（替代扫码弹窗）',
  enabledDesc: '关闭后恢复系统默认的 4 步点餐引导弹窗',
  modeTemplateTitle: '🧩 自定义模板模式',
  modeTemplateDesc: '直接同步后台自助餐套餐与各时段成人/儿童价格，支持自定义标题、儿童说明与皮肤',
  modePosterTitle: '🖼️ 直接上传海报模式',
  modePosterDesc: '直接上传门店设计好的海报长图（支持按语言上传），底部自动固定「开始点餐」按钮',
  sectionPoster: '2. 上传欢迎页海报',
  removePoster: '移除此语言海报',
  uploadingPoster: '正在压缩并上传海报…',
  choosePoster: '点击选择本地海报图片（JPG / PNG / WebP）',
  posterHint: '建议竖版长图；未上传其他语言时，客人会自动看到默认语言海报。',
  sectionHero: '2. 顶部招牌区',
  headlineLabel: '主标题',
  subtitleLabel: '副标题（强调字）',
  introLabel: '欢迎导语（可选）',
  sectionBuffets: '3. 套餐展示与儿童说明',
  syncedBadge: '价格自动同步「自助餐定价」',
  emptyBuffets: '当前还没有已启用的自助餐套餐和价格规则。请先在「设置 → 自助餐定价」中配置，此处会自动拉取展示。',
  syncedColumnsCount: '已自动同步 {n} 个时段价格列（含成人/儿童价）',
  childRuleLabel: '儿童身高/年龄说明',
  childFreeLabel: '免费年龄高亮提示',
  sectionLegendCta: '4. 加价图例、备注与按钮',
  showLegendLabel: '显示底部「加价 / 时段限定图标」说明框',
  showLegendDesc: '解释 +1€ / 晚餐 / 节假日限定菜品角标',
  legendTitleLabel: '说明框标题',
  legendBodyLabel: '说明框正文',
  footnoteLabel: '底部小字备注（含税 / 酒水等）',
  ctaLabel: '底部「开始点餐」按钮文案',
  saveBtn: '保存欢迎页设置',
  saveOk: '欢迎页设置已保存并生效',
  saveFail: '保存失败，请重试',
  posterUploaded: '海报已上传并同步到预览',
  posterRemoved: '已移除当前语言海报',
  posterTooLarge: '图片过大，请换一张更小的图片（压缩后需 ≤1MB）',
  posterUploadFail: '海报处理失败，请重试',
  previewLabel: '客人手机实时预览',
};

const EN: GuestWelcomeSettingsCopy = {
  title: 'Guest QR Welcome Page',
  subtitle: 'Replaces the default 4-step QR scan intro modal with either an uploaded poster or live buffet pricing template.',
  sectionSwitchMode: '1. Master Switch & Mode',
  enabledLabel: 'Enable custom welcome page (replaces QR intro modal)',
  enabledDesc: 'When off, guests see the default 4-step ordering intro modal',
  modeTemplateTitle: '🧩 Custom Template',
  modeTemplateDesc: 'Auto-syncs active buffet packages and live adult/child pricing from Buffet settings',
  modePosterTitle: '🖼️ Poster Image Upload',
  modePosterDesc: 'Upload your own designed poster image per language with a sticky start-ordering button',
  sectionPoster: '2. Upload Welcome Poster',
  removePoster: 'Remove poster',
  uploadingPoster: 'Compressing & uploading…',
  choosePoster: 'Choose poster image (JPG / PNG / WebP)',
  posterHint: 'Vertical poster recommended. Missing languages automatically fall back to default language.',
  sectionHero: '2. Brand Header',
  headlineLabel: 'Headline',
  subtitleLabel: 'Subtitle',
  introLabel: 'Welcome intro (optional)',
  sectionBuffets: '3. Buffet Packages & Child Rules',
  syncedBadge: 'Prices synced from Buffet settings',
  emptyBuffets: 'No active buffet packages with pricing rules yet. Configure them in Settings → Buffet.',
  syncedColumnsCount: '{n} live pricing columns synced (adult & child)',
  childRuleLabel: 'Child height / age rule',
  childFreeLabel: 'Free child highlight',
  sectionLegendCta: '4. Legend, Footnote & CTA',
  showLegendLabel: 'Show supplement icon legend box',
  showLegendDesc: 'Explains +1€ / Dinner / Holiday dish icons',
  legendTitleLabel: 'Legend title',
  legendBodyLabel: 'Legend body',
  footnoteLabel: 'Footnote (VAT / drinks note)',
  ctaLabel: 'Start ordering button',
  saveBtn: 'Save Welcome Settings',
  saveOk: 'Welcome page settings saved',
  saveFail: 'Save failed. Please try again.',
  posterUploaded: 'Poster uploaded and synced to preview',
  posterRemoved: 'Poster removed for this language',
  posterTooLarge: 'Image is too large (must be ≤1MB after compression)',
  posterUploadFail: 'Failed to process poster image',
  previewLabel: 'Live Guest Phone Preview',
};

const PT: GuestWelcomeSettingsCopy = {
  title: 'Página de Boas-vindas QR',
  subtitle: 'Substitui o guia inicial de 4 passos por um cartaz próprio ou modelo ligado aos preços do buffet em tempo real.',
  sectionSwitchMode: '1. Ativação e Modo',
  enabledLabel: 'Ativar página de boas-vindas personalizada',
  enabledDesc: 'Quando desativada, o cliente vê o guia padrão de 4 passos',
  modeTemplateTitle: '🧩 Modelo Personalizável',
  modeTemplateDesc: 'Sincroniza automaticamente os planos e preços (adulto/infantil) das definições de Buffet',
  modePosterTitle: '🖼️ Carregar Cartaz Próprio',
  modePosterDesc: 'Carregue uma imagem de cartaz por idioma com botão fixo para começar a pedir',
  sectionPoster: '2. Carregar Cartaz de Boas-vindas',
  removePoster: 'Remover cartaz',
  uploadingPoster: 'A comprimir e carregar…',
  choosePoster: 'Escolher imagem do cartaz (JPG / PNG / WebP)',
  posterHint: 'Recomenda-se cartaz vertical. Idiomas sem imagem usam o idioma predefinido.',
  sectionHero: '2. Cabeçalho da Marca',
  headlineLabel: 'Título principal',
  subtitleLabel: 'Subtítulo',
  introLabel: 'Texto de boas-vindas (opcional)',
  sectionBuffets: '3. Planos Buffet e Regras Infantis',
  syncedBadge: 'Preços sincronizados de Buffet',
  emptyBuffets: 'Ainda não existem planos de buffet ativos com regras de preço. Configure em Definições → Buffet.',
  syncedColumnsCount: '{n} colunas de preço sincronizadas (adulto e infantil)',
  childRuleLabel: 'Regra infantil (altura / idade)',
  childFreeLabel: 'Destaque gratuito infantil',
  sectionLegendCta: '4. Legenda, Rodapé e Botão',
  showLegendLabel: 'Mostrar caixa de legenda de suplementos',
  showLegendDesc: 'Explica os ícones +1€ / Jantar / Feriado',
  legendTitleLabel: 'Título da legenda',
  legendBodyLabel: 'Texto da legenda',
  footnoteLabel: 'Nota de rodapé (IVA / bebidas)',
  ctaLabel: 'Texto do botão «Começar a Pedir»',
  saveBtn: 'Guardar Definições',
  saveOk: 'Definições da página de boas-vindas guardadas',
  saveFail: 'Falha ao guardar. Tente novamente.',
  posterUploaded: 'Cartaz carregado e atualizado na pré-visualização',
  posterRemoved: 'Cartaz removido para este idioma',
  posterTooLarge: 'Imagem demasiado grande (máx. 1MB após compressão)',
  posterUploadFail: 'Falha ao processar a imagem do cartaz',
  previewLabel: 'Pré-visualização em Tempo Real',
};

export function getGuestWelcomeSettingsCopy(lang: UILanguage): GuestWelcomeSettingsCopy {
  if (lang === 'zh') return ZH;
  if (lang === 'pt') return PT;
  return EN;
}
