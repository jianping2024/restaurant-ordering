import type { UILanguage } from '@/lib/i18n';
import type { LoyaltyLedgerReason } from '@/lib/loyalty/loyalty-rules';

export type LoyaltyMessages = {
  tabLoyalty: string;
  rulesTitle: string;
  rulesHint: string;
  enabled: string;
  earnMode: string;
  modePerAmount: string;
  modePerVisit: string;
  pointsPerUnit: string;
  amountUnitEur: string;
  minSpendEur: string;
  tiersTitle: string;
  tiersHint: string;
  addTier: string;
  editTier: string;
  tierName: string;
  tierThreshold: string;
  tierValidDays: string;
  tierEmpty: string;
  enable: string;
  disable: string;
  pointsBalance: string;
  pointsUnit: string;
  earnCount30d: string;
  manualAdjust: string;
  adjustDelta: string;
  adjustNote: string;
  adjustDone: string;
  ledgerTitle: string;
  ledgerEmpty: string;
  redeemTitle: string;
  redeemHint: string;
  redeemEmpty: string;
  redeemBtn: string;
  redeemCost: string;
  redeemDone: string;
  redeemInsufficient: string;
  manualPointsMax: string;
  paymentMethodLabel: string;
  paymentMemberLabel: string;
  correctMember: string;
  correctMemberTitle: string;
  correctMemberSearch: string;
  correctMemberDone: string;
  reasons: Record<LoyaltyLedgerReason, string>;
  errors: Record<string, string>;
};

const zh: LoyaltyMessages = {
  tabLoyalty: '积分规则',
  rulesTitle: '堂食攒分规则',
  rulesHint: '全程整数分，按扣完券后实收计算；收款成功时入账。上线前的消费不补分。',
  enabled: '启用积分',
  earnMode: '攒分方式',
  modePerAmount: '按实收消费金额',
  modePerVisit: '按有效消费次数（每桌每人最多 1 次）',
  pointsPerUnit: '每次/每档获得积分',
  amountUnitEur: '每满多少欧元（€）',
  minSpendEur: '单笔最低实收门槛（€）',
  tiersTitle: '积分兑换菜单',
  tiersHint: '客人必须主动点击「兑换」才会扣分生券，系统不会自动扣分。',
  addTier: '新增兑换项',
  editTier: '编辑兑换项',
  tierName: '兑换项名称',
  tierThreshold: '所需积分',
  tierValidDays: '兑出券有效天数',
  tierEmpty: '暂无兑换项',
  enable: '启用',
  disable: '停用',
  pointsBalance: '当前积分',
  pointsUnit: '分',
  earnCount30d: '近 30 天攒分',
  manualAdjust: '手动调积分',
  adjustDelta: '增减分值（负数扣分）',
  adjustNote: '备注（必填）',
  adjustDone: '积分已调整',
  ledgerTitle: '积分流水',
  ledgerEmpty: '暂无积分记录',
  redeemTitle: '积分兑换优惠券',
  redeemHint: '确认兑换后立即扣分并放入「我的优惠券」。',
  redeemEmpty: '门店暂未上架兑换项',
  redeemBtn: '兑换',
  redeemCost: '{points} 分',
  redeemDone: '兑换成功，券已放入「我的优惠券」',
  redeemInsufficient: '积分不足',
  manualPointsMax: '手动调分单次上限',
  paymentMethodLabel: '支付方式',
  paymentMemberLabel: '关联会员',
  correctMember: '更正会员',
  correctMemberTitle: '更正本单会员',
  correctMemberSearch: '搜索会员姓名 / 手机号 / 邮箱',
  correctMemberDone: '会员已更正，积分已同步调整',
  reasons: {
    earn_dine_in: '堂食消费攒分',
    earn_takeaway: '外卖消费攒分',
    wrong_member_reversal: '扫错会员扣回',
    wrong_member_credit: '扫错会员补发',
    tier_redeem: '积分兑换优惠券',
    tier_refund: '兑换券作废退分',
    manual_adjust: '手动调整',
  },
  errors: {
    invalid_loyalty_rule: '请检查积分规则数值',
    invalid_tier: '请检查兑换项内容',
    invalid_tier_name: '请至少填写一种语言的名称',
    invalid_adjust: '请填写非零整数分值',
    invalid_request: '请求参数无效，请重试',
    note_required: '请填写调整备注',
    over_points_limit: '超过单次手动调分上限',
    insufficient_points: '积分不足',
    tier_not_found: '兑换项不存在或已停用',
    dish_not_found: '对应菜品已不存在',
    member_not_active: '会员当前不可用',
    customer_program_disabled: '门店暂未开启会员功能',
    not_found: '未找到对应记录',
    customer_not_found: '未找到该会员',
    payment_not_found: '未找到该笔收款',
    payment_no_member: '该笔收款未关联会员',
    same_member: '不能更正为同一位会员',
    correction_expired: '仅限收款当天更正',
    coupon_payment_locked: '已用券的收款不能更正会员',
    loyalty_save_failed: '保存积分设置失败，请稍后重试',
    loyalty_redeem_failed: '兑换失败，请稍后重试',
    loyalty_adjust_failed: '积分调整失败，请稍后重试',
    loyalty_correct_failed: '更正会员失败，请稍后重试',
    dependency_unavailable: '服务暂时不可用，请稍后重试',
    fallback: '操作失败，请稍后重试',
  },
};

const en: LoyaltyMessages = {
  tabLoyalty: 'Loyalty points',
  rulesTitle: 'Dine-in earn rules',
  rulesHint: 'Whole integer points based on amount paid after coupons. No retroactive credit.',
  enabled: 'Enable points',
  earnMode: 'Earn mode',
  modePerAmount: 'By amount paid',
  modePerVisit: 'By visit (max once per table per member)',
  pointsPerUnit: 'Points per unit / visit',
  amountUnitEur: 'Amount per unit (€)',
  minSpendEur: 'Minimum spend (€)',
  tiersTitle: 'Reward menu',
  tiersHint: 'Guests actively tap Redeem to spend points. Points are never deducted automatically.',
  addTier: 'Add reward',
  editTier: 'Edit reward',
  tierName: 'Reward title',
  tierThreshold: 'Points needed',
  tierValidDays: 'Coupon validity (days)',
  tierEmpty: 'No reward tiers yet',
  enable: 'Enable',
  disable: 'Disable',
  pointsBalance: 'Points balance',
  pointsUnit: 'pts',
  earnCount30d: 'Earns (30d)',
  manualAdjust: 'Adjust points',
  adjustDelta: 'Delta (negative to deduct)',
  adjustNote: 'Note (required)',
  adjustDone: 'Points adjusted',
  ledgerTitle: 'Points ledger',
  ledgerEmpty: 'No points activity yet',
  redeemTitle: 'Redeem points',
  redeemHint: 'Points are deducted immediately and the coupon appears under My coupons.',
  redeemEmpty: 'No rewards available right now',
  redeemBtn: 'Redeem',
  redeemCost: '{points} pts',
  redeemDone: 'Redeemed! Check My coupons.',
  redeemInsufficient: 'Not enough points',
  manualPointsMax: 'Max manual points delta',
  paymentMethodLabel: 'Payment method',
  paymentMemberLabel: 'Member',
  correctMember: 'Reassign member',
  correctMemberTitle: 'Reassign payment member',
  correctMemberSearch: 'Search member name / phone / email',
  correctMemberDone: 'Member reassigned and points updated',
  reasons: {
    earn_dine_in: 'Dine-in points earned',
    earn_takeaway: 'Takeaway points earned',
    wrong_member_reversal: 'Wrong member reversal',
    wrong_member_credit: 'Wrong member credit',
    tier_redeem: 'Redeemed for coupon',
    tier_refund: 'Voided coupon refund',
    manual_adjust: 'Manual adjustment',
  },
  errors: {
    invalid_loyalty_rule: 'Check the loyalty rule values',
    invalid_tier: 'Check the reward fields',
    invalid_tier_name: 'Enter a name in at least one language',
    invalid_adjust: 'Enter a non-zero integer delta',
    invalid_request: 'Invalid request, please try again',
    note_required: 'A note is required',
    over_points_limit: 'Exceeds the manual adjustment limit',
    insufficient_points: 'Not enough points',
    tier_not_found: 'Reward unavailable',
    dish_not_found: 'Dish no longer exists',
    member_not_active: 'Member is not active',
    customer_program_disabled: 'Loyalty program is not enabled',
    not_found: 'Record not found',
    customer_not_found: 'Member not found',
    payment_not_found: 'Payment not found',
    payment_no_member: 'This payment has no member attached',
    same_member: 'Select a different member',
    correction_expired: 'Only same-day payments can be corrected',
    coupon_payment_locked: 'Coupon payments cannot be reassigned',
    loyalty_save_failed: 'Failed to save loyalty settings, please try again',
    loyalty_redeem_failed: 'Failed to redeem reward, please try again',
    loyalty_adjust_failed: 'Failed to adjust points, please try again',
    loyalty_correct_failed: 'Failed to reassign member, please try again',
    dependency_unavailable: 'Service temporarily unavailable, please try again',
    fallback: 'Action failed, please try again',
  },
};

const pt: LoyaltyMessages = {
  tabLoyalty: 'Pontos',
  rulesTitle: 'Regras de pontos (mesa)',
  rulesHint: 'Pontos inteiros calculados pelo valor pago após cupões. Sem crédito retroativo.',
  enabled: 'Ativar pontos',
  earnMode: 'Modo de acumulação',
  modePerAmount: 'Por valor pago',
  modePerVisit: 'Por visita (máx. 1x por mesa e membro)',
  pointsPerUnit: 'Pontos por unidade / visita',
  amountUnitEur: 'Valor por unidade (€)',
  minSpendEur: 'Mínimo pago (€)',
  tiersTitle: 'Menu de prémios',
  tiersHint: 'O cliente tem de carregar em Trocar. Os pontos nunca são descontados automaticamente.',
  addTier: 'Adicionar prémio',
  editTier: 'Editar prémio',
  tierName: 'Nome do prémio',
  tierThreshold: 'Pontos necessários',
  tierValidDays: 'Validade do cupão (dias)',
  tierEmpty: 'Sem prémios definidos',
  enable: 'Ativar',
  disable: 'Desativar',
  pointsBalance: 'Saldo de pontos',
  pointsUnit: 'pts',
  earnCount30d: 'Acumulações (30d)',
  manualAdjust: 'Ajustar pontos',
  adjustDelta: 'Diferença (negativo desconta)',
  adjustNote: 'Nota (obrigatória)',
  adjustDone: 'Pontos ajustados',
  ledgerTitle: 'Movimentos de pontos',
  ledgerEmpty: 'Sem movimentos de pontos',
  redeemTitle: 'Trocar pontos por cupões',
  redeemHint: 'Os pontos são descontados de imediato e o cupão surge em Os meus cupões.',
  redeemEmpty: 'Sem prémios disponíveis de momento',
  redeemBtn: 'Trocar',
  redeemCost: '{points} pts',
  redeemDone: 'Troca efetuada! Veja em Os meus cupões.',
  redeemInsufficient: 'Pontos insuficientes',
  manualPointsMax: 'Limite de ajuste manual',
  paymentMethodLabel: 'Método de pagamento',
  paymentMemberLabel: 'Membro',
  correctMember: 'Corrigir membro',
  correctMemberTitle: 'Corrigir membro do pagamento',
  correctMemberSearch: 'Pesquisar nome / telemóvel / email',
  correctMemberDone: 'Membro corrigido e pontos atualizados',
  reasons: {
    earn_dine_in: 'Pontos em mesa',
    earn_takeaway: 'Pontos em takeaway',
    wrong_member_reversal: 'Estorno membro errado',
    wrong_member_credit: 'Crédito membro correto',
    tier_redeem: 'Troca por cupão',
    tier_refund: 'Devolução cupão anulado',
    manual_adjust: 'Ajuste manual',
  },
  errors: {
    invalid_loyalty_rule: 'Verifique os valores da regra',
    invalid_tier: 'Verifique os campos do prémio',
    invalid_tier_name: 'Indique o nome pelo menos num idioma',
    invalid_adjust: 'Indique um inteiro diferente de zero',
    invalid_request: 'Pedido inválido, tente novamente',
    note_required: 'A nota é obrigatória',
    over_points_limit: 'Ultrapassa o limite de ajuste manual',
    insufficient_points: 'Pontos insuficientes',
    tier_not_found: 'Prémio indisponível',
    dish_not_found: 'O prato já não existe',
    member_not_active: 'Membro inativo',
    customer_program_disabled: 'Programa de fidelidade desativado',
    not_found: 'Registo não encontrado',
    customer_not_found: 'Membro não encontrado',
    payment_not_found: 'Pagamento não encontrado',
    payment_no_member: 'Este pagamento não tem membro associado',
    same_member: 'Escolha um membro diferente',
    correction_expired: 'Só é possível corrigir no próprio dia',
    coupon_payment_locked: 'Pagamentos com cupão não podem ser alterados',
    loyalty_save_failed: 'Falha ao guardar as regras de pontos, tente novamente',
    loyalty_redeem_failed: 'Falha ao trocar o prémio, tente novamente',
    loyalty_adjust_failed: 'Falha ao ajustar os pontos, tente novamente',
    loyalty_correct_failed: 'Falha ao corrigir o membro, tente novamente',
    dependency_unavailable: 'Serviço temporariamente indisponível, tente novamente',
    fallback: 'Operação falhou, tente novamente',
  },
};

const ALL: Partial<Record<UILanguage, LoyaltyMessages>> = { zh, en, pt };

export function getLoyaltyMessages(lang: UILanguage): LoyaltyMessages {
  return ALL[lang] ?? en;
}

export function loyaltyErrorText(t: LoyaltyMessages, code: string): string {
  return t.errors[code] ?? t.errors.fallback ?? code;
}
