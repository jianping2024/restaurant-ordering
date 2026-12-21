import { LANDING_PRIMARY_WHATSAPP } from '@/lib/landing/contact';
import type { LandingLanguage } from '@/lib/landing/types';

export const LEGAL_ENTITY = {
  legalName: 'FAINA VAIDOSA, LDA',
  nif: '519655290',
  address: 'Rua Luciano Cordeiro, 88, 6º, 1150-218 Lisboa, Portugal',
  country: 'Portugal',
  phone: LANDING_PRIMARY_WHATSAPP.display,
  phoneHref: `tel:${LANDING_PRIMARY_WHATSAPP.display.replace(/\s+/g, '')}`,
  email: 'hello@oulin.eu',
  emailHref: 'mailto:hello@oulin.eu',
  updatedAt: '2026-12-21',
} as const;

export const LEGAL_LINKS = {
  termsPath: '/legal/terms',
  privacyPath: '/legal/privacy',
  ralSectionHref: '/legal/terms#ral',
  livroReclamacoes: 'https://www.livroreclamacoes.pt/Inicio/',
  portalConsumidor: 'https://www.consumidor.gov.pt/',
  cacclName: 'CACCL — Centro de Arbitragem de Conflitos de Consumo de Lisboa',
  cacclAddress: 'Rua dos Douradores, n.º 112 - 2.º, 1100-207 Lisboa',
  cacclPhone: '+351 218 807 030',
  cacclEmail: 'rececao@centroarbitragemlisboa.pt',
  cacclUrl: 'https://www.centroarbitragemlisboa.pt/',
  cnpdUrl: 'https://www.cnpd.pt/',
} as const;

export type LegalSection = {
  id: string;
  heading: string;
  paragraphs: readonly string[];
  bullets?: readonly string[];
  links?: readonly { label: string; href: string; external?: boolean }[];
};

export type LegalDocument = {
  title: string;
  subtitle: string;
  updatedLabel: string;
  sections: readonly LegalSection[];
};

type LegalBundle = {
  backHome: string;
  switchToTerms: string;
  switchToPrivacy: string;
  sellerHeading: string;
  labels: {
    legalName: string;
    nif: string;
    address: string;
    phone: string;
    email: string;
  };
  terms: LegalDocument;
  privacy: LegalDocument;
};

const LEGAL_COPY: Record<'zh' | 'en' | 'pt', LegalBundle> = {
  pt: {
    backHome: '← Voltar à página inicial',
    switchToTerms: 'Termos e Condições',
    switchToPrivacy: 'Política de Privacidade',
    sellerHeading: 'Identificação do Prestador',
    labels: {
      legalName: 'Denominação fiscal',
      nif: 'NIF / NIPC',
      address: 'Morada física',
      phone: 'Telefone',
      email: 'E-mail',
    },
    terms: {
      title: 'Termos e Condições',
      subtitle:
        'Condições gerais de contratação e utilização do software de gestão e pedidos digitais para restauração disponibilizado pela FAINA VAIDOSA, LDA em oulin.eu.',
      updatedLabel: `Última atualização: ${LEGAL_ENTITY.updatedAt}`,
      sections: [
        {
          id: 'objeto',
          heading: '1. Objeto e âmbito',
          paragraphs: [
            'Os presentes Termos e Condições regulam o acesso e a subscrição do software como serviço (SaaS) disponibilizado através do domínio oulin.eu e subdomínios associados (incluindo app.oulin.eu), destinado a estabelecimentos de restauração e entidades empresariais.',
            'Ao subscrever ou utilizar o serviço, o cliente declara aceitar integralmente os presentes Termos e Condições.',
          ],
        },
        {
          id: 'precos',
          heading: '2. Preços, pagamento e faturação',
          paragraphs: [
            'Os valores das subscrições (anuais ou outros planos acordados) são apresentados em euros (€) e acrescem do IVA à taxa legal em vigor, quando aplicável.',
            'Os pagamentos online podem ser processados através da plataforma de pagamentos ifthenpay (incluindo os métodos disponibilizados no checkout, como Multibanco, MB WAY ou cartão bancário). A fatura correspondente é emitida pela FAINA VAIDOSA, LDA após confirmação do pagamento.',
          ],
        },
        {
          id: 'entrega',
          heading: '3. Prazos e condições de entrega / prestação do serviço',
          paragraphs: [
            'O serviço consiste no fornecimento digital de uma plataforma SaaS, não existindo envio físico de mercadorias na subscrição de software.',
          ],
          bullets: [
            'Ativação da conta e renovação de subscrição: disponibilização digital em até 24 horas úteis após a confirmação do pagamento.',
            'Abrangência territorial: serviço acessível online em Portugal e nos restantes países da União Europeia onde o cliente opere.',
            'Acompanhamento técnico e formação: prestados remotamente ou presencialmente em Portugal, conforme o plano e o agendamento acordados com o cliente.',
            'Equipamentos físicos (quando adquiridos separadamente, ex.: impressoras ou terminais): prazos e condições de entrega são comunicados previamente na proposta comercial específica.',
          ],
        },
        {
          id: 'livre-resolucao',
          heading: '4. Direito de livre resolução e cancelamento',
          paragraphs: [
            'Nos termos do artigo 10.º do Decreto-Lei n.º 24/2014, de 14 de fevereiro (alterado pelo Decreto-Lei n.º 109-G/2021), o consumidor que celebre um contrato à distância dispõe de um prazo de 14 dias consecutivos, a contar da data de celebração do contrato, para exercer o direito de livre resolução, sem necessidade de indicar qualquer motivo.',
            'Para exercer esse direito, o cliente deve comunicar a sua decisão de forma inequívoca para o e-mail hello@oulin.eu ou para a morada Rua Luciano Cordeiro, 88, 6º, 1150-218 Lisboa, Portugal, indicando a denominação, data de contratação e dados da fatura.',
            'Exceção legal (artigo 17.º do Decreto-Lei n.º 24/2014): no caso de prestação de serviços digitais ou conteúdos digitais cuja execução tenha início durante o prazo de livre resolução com o consentimento prévio e expresso do cliente, o direito de livre resolução pode cessar após a execução integral ou ser sujeito ao pagamento proporcional do serviço já prestado.',
            'Em contratos celebrados exclusivamente entre empresas (B2B) no âmbito da respetiva atividade profissional, o regime de cancelamento e reembolso rege-se pelo plano contratado e pela legislação comercial aplicável.',
          ],
        },
        {
          id: 'ral',
          heading: '5. Resolução Alternativa de Litígios de Consumo (RAL)',
          paragraphs: [
            'Em caso de litígio de consumo, nos termos da Lei n.º 144/2015, de 8 de setembro, o consumidor pode recorrer a uma Entidade de Resolução Alternativa de Litígios de Consumo (RAL).',
            `Entidade competente na área da sede do prestador: ${LEGAL_LINKS.cacclName}.`,
          ],
          bullets: [
            `Morada: ${LEGAL_LINKS.cacclAddress}`,
            `Telefone: ${LEGAL_LINKS.cacclPhone}`,
            `E-mail: ${LEGAL_LINKS.cacclEmail}`,
          ],
          links: [
            { label: 'Website do CACCL', href: LEGAL_LINKS.cacclUrl, external: true },
            { label: 'Portal do Consumidor (outras entidades RAL)', href: LEGAL_LINKS.portalConsumidor, external: true },
          ],
        },
        {
          id: 'livro-reclamacoes',
          heading: '6. Livro de Reclamações Eletrónico',
          paragraphs: [
            'Qualquer consumidor ou utilizador pode apresentar reclamações através da plataforma oficial do Livro de Reclamações Eletrónico.',
          ],
          links: [
            {
              label: 'Aceder ao Livro de Reclamações Eletrónico',
              href: LEGAL_LINKS.livroReclamacoes,
              external: true,
            },
          ],
        },
        {
          id: 'lei',
          heading: '7. Lei aplicável e foro',
          paragraphs: [
            'Os presentes Termos e Condições regem-se pela lei portuguesa. Sem prejuízo das normas legais imperativas de proteção do consumidor, é competente o foro da comarca de Lisboa para a resolução de quaisquer litígios.',
          ],
        },
      ],
    },
    privacy: {
      title: 'Política de Privacidade e Proteção de Dados',
      subtitle:
        'Informação sobre o tratamento de dados pessoais realizado pela FAINA VAIDOSA, LDA em conformidade com o RGPD (Regulamento (UE) 2016/679) e a legislação portuguesa aplicável.',
      updatedLabel: `Última atualização: ${LEGAL_ENTITY.updatedAt}`,
      sections: [
        {
          id: 'responsavel',
          heading: '1. Responsável pelo tratamento',
          paragraphs: [
            'A entidade responsável pelo tratamento dos dados pessoais recolhidos através de oulin.eu e app.oulin.eu é a FAINA VAIDOSA, LDA (NIPC 519655290), com sede em Rua Luciano Cordeiro, 88, 6º, 1150-218 Lisboa, Portugal.',
            'Para qualquer questão relacionada com proteção de dados, pode contactar-nos através do e-mail hello@oulin.eu ou do telefone +351 925 736 572.',
          ],
        },
        {
          id: 'dados',
          heading: '2. Dados recolhidos e finalidades',
          paragraphs: ['Tratamos apenas os dados necessários à prestação do serviço e cumprimento de obrigações legais:'],
          bullets: [
            'Dados de identificação e contacto comercial (nome, empresa, NIF, morada, e-mail, telefone) para criação e gestão de conta, contratação e suporte.',
            'Dados de faturação e pagamento (valores, referências de transação e comprovativos) para emissão de faturas e cumprimento fiscal; os dados sensíveis de pagamento são tratados diretamente pelo prestador de pagamentos (ifthenpay).',
            'Dados técnicos estritamente necessários ao funcionamento e segurança da plataforma (registos de sessão, idioma preferido e logs de auditoria).',
          ],
        },
        {
          id: 'base-legal',
          heading: '3. Fundamento jurídico e conservação',
          paragraphs: [
            'O tratamento baseia-se na execução do contrato de prestação de serviços, no cumprimento de obrigações legais e fiscais, no interesse legítimo de segurança da plataforma e, quando aplicável, no consentimento do titular.',
            'Os dados são conservados apenas durante o período necessário às finalidades indicadas e pelo prazo exigido pela legislação fiscal e contabilística em vigor em Portugal.',
          ],
        },
        {
          id: 'partilha',
          heading: '4. Subcontratantes e segurança',
          paragraphs: [
            'Não vendemos nem cedemos dados pessoais a terceiros para fins de marketing. Os dados podem ser partilhados estritamente com subcontratantes essenciais à operação do serviço (infraestrutura cloud, base de dados, e-mail e processador de pagamentos ifthenpay), sujeitos a obrigações de confidencialidade e segurança.',
            'Adotamos medidas técnicas e organizativas adequadas, incluindo ligações encriptadas (HTTPS/TLS) e controlos de acesso por perfil.',
          ],
        },
        {
          id: 'direitos',
          heading: '5. Direitos dos titulares',
          paragraphs: [
            'Nos termos do RGPD, o titular dos dados tem direito a solicitar o acesso, retificação, apagamento, limitação do tratamento, portabilidade e oposição ao tratamento dos seus dados pessoais, através do e-mail hello@oulin.eu.',
            'Caso considere que o tratamento dos seus dados viola a legislação aplicável, tem o direito de apresentar reclamação junto da Comissão Nacional de Proteção de Dados (CNPD).',
          ],
          links: [{ label: 'CNPD — Comissão Nacional de Proteção de Dados', href: LEGAL_LINKS.cnpdUrl, external: true }],
        },
      ],
    },
  },
  en: {
    backHome: '← Back to home',
    switchToTerms: 'Terms & Conditions',
    switchToPrivacy: 'Privacy Policy',
    sellerHeading: 'Service Provider Details',
    labels: {
      legalName: 'Legal name',
      nif: 'Tax ID (NIF / NIPC)',
      address: 'Address',
      phone: 'Phone',
      email: 'Email',
    },
    terms: {
      title: 'Terms & Conditions',
      subtitle:
        'General terms for subscribing to and using the restaurant SaaS platform provided by FAINA VAIDOSA, LDA at oulin.eu.',
      updatedLabel: `Last updated: ${LEGAL_ENTITY.updatedAt}`,
      sections: [
        {
          id: 'objeto',
          heading: '1. Scope',
          paragraphs: [
            'These Terms & Conditions govern access to and subscription of the software-as-a-service (SaaS) platform provided via oulin.eu and related subdomains (including app.oulin.eu) for restaurants and business entities.',
          ],
        },
        {
          id: 'precos',
          heading: '2. Pricing, payment, and invoicing',
          paragraphs: [
            'Subscription fees (annual or other agreed plans) are stated in euros (€) plus applicable statutory VAT.',
            'Online payments may be processed through ifthenpay (including the methods enabled at checkout such as Multibanco, MB WAY, or card). Invoices are issued by FAINA VAIDOSA, LDA upon payment confirmation.',
          ],
        },
        {
          id: 'entrega',
          heading: '3. Delivery and service provision',
          paragraphs: [
            'The service is delivered digitally as a cloud SaaS platform. No physical shipping is required for software subscriptions.',
          ],
          bullets: [
            'Account activation and renewal: digital activation within 24 business hours after payment confirmation.',
            'Geographic coverage: accessible online in Portugal and across EU markets where the customer operates.',
            'Support and onboarding: delivered remotely or on-site in Portugal, as agreed for the selected plan.',
          ],
        },
        {
          id: 'livre-resolucao',
          heading: '4. Right of withdrawal (Decree-Law no. 24/2014)',
          paragraphs: [
            'Under Article 10 of Portuguese Decree-Law no. 24/2014 of 14 February, consumers concluding a distance contract have 14 consecutive days from contract conclusion to withdraw without giving any reason.',
            'To exercise this right, notify hello@oulin.eu or write to Rua Luciano Cordeiro, 88, 6º, 1150-218 Lisboa, Portugal, referencing the company/customer name and invoice details.',
            'Statutory exception (Article 17 of Decree-Law no. 24/2014): where digital services begin during the withdrawal period with prior express consent, the right of withdrawal may lapse upon full performance or be subject to proportional payment for service already provided. Pure B2B contracts follow the agreed commercial plan.',
          ],
        },
        {
          id: 'ral',
          heading: '5. Alternative Dispute Resolution (RAL)',
          paragraphs: [
            'Under Portuguese Law no. 144/2015, consumers may use an Alternative Dispute Resolution entity.',
            `Competent centre for our registered office: ${LEGAL_LINKS.cacclName}.`,
          ],
          bullets: [
            `Address: ${LEGAL_LINKS.cacclAddress}`,
            `Phone: ${LEGAL_LINKS.cacclPhone}`,
            `Email: ${LEGAL_LINKS.cacclEmail}`,
          ],
          links: [
            { label: 'CACCL Website', href: LEGAL_LINKS.cacclUrl, external: true },
            { label: 'Portal do Consumidor (other RAL bodies)', href: LEGAL_LINKS.portalConsumidor, external: true },
          ],
        },
        {
          id: 'livro-reclamacoes',
          heading: '6. Electronic Complaints Book (Livro de Reclamações)',
          paragraphs: [
            'Complaints may be submitted via the official Portuguese Electronic Complaints Book platform.',
          ],
          links: [
            {
              label: 'Open Livro de Reclamações Eletrónico',
              href: LEGAL_LINKS.livroReclamacoes,
              external: true,
            },
          ],
        },
        {
          id: 'lei',
          heading: '7. Governing law',
          paragraphs: [
            'These Terms & Conditions are governed by Portuguese law. Without prejudice to mandatory consumer protection rules, the courts of Lisbon have jurisdiction.',
          ],
        },
      ],
    },
    privacy: {
      title: 'Privacy & Data Protection Policy',
      subtitle:
        'How FAINA VAIDOSA, LDA processes personal data under the GDPR (EU Regulation 2016/679) and applicable Portuguese law.',
      updatedLabel: `Last updated: ${LEGAL_ENTITY.updatedAt}`,
      sections: [
        {
          id: 'responsavel',
          heading: '1. Data controller',
          paragraphs: [
            'FAINA VAIDOSA, LDA (NIF 519655290), Rua Luciano Cordeiro, 88, 6º, 1150-218 Lisboa, Portugal, is the data controller for oulin.eu and app.oulin.eu.',
            'Contact: hello@oulin.eu · +351 925 736 572.',
          ],
        },
        {
          id: 'dados',
          heading: '2. Data collected and purposes',
          paragraphs: ['We only process data required to operate the SaaS service and meet legal obligations:'],
          bullets: [
            'Business identification and contact details (name, company, tax ID, address, email, phone) for account setup, contracting, and support.',
            'Billing and transaction references for invoicing and tax compliance; sensitive payment details are handled directly by the payment provider (ifthenpay).',
            'Essential technical logs (session state, language preference, security audit logs).',
          ],
        },
        {
          id: 'base-legal',
          heading: '3. Legal basis and retention',
          paragraphs: [
            'Processing relies on contract performance, legal/tax obligations, legitimate security interests, and consent where applicable. Data is retained only as long as required by the service and Portuguese tax law.',
          ],
        },
        {
          id: 'partilha',
          heading: '4. Processors and security',
          paragraphs: [
            'We do not sell personal data. Essential processors (cloud hosting, database, email, and ifthenpay payment processing) operate under confidentiality and security safeguards, with encrypted HTTPS/TLS connections.',
          ],
        },
        {
          id: 'direitos',
          heading: '5. Your rights',
          paragraphs: [
            'Under the GDPR you may request access, rectification, erasure, restriction, portability, or objection by emailing hello@oulin.eu. You may also lodge a complaint with Portugal’s supervisory authority (CNPD).',
          ],
          links: [{ label: 'CNPD — National Data Protection Commission', href: LEGAL_LINKS.cnpdUrl, external: true }],
        },
      ],
    },
  },
  zh: {
    backHome: '← 返回首页',
    switchToTerms: '服务条款',
    switchToPrivacy: '隐私与数据保护',
    sellerHeading: '服务商主体信息',
    labels: {
      legalName: '公司法定名称',
      nif: '税号（NIF / NIPC）',
      address: '注册地址',
      phone: '联系电话',
      email: '联系邮箱',
    },
    terms: {
      title: '服务条款（Termos e Condições）',
      subtitle: '适用于 FAINA VAIDOSA, LDA 在 oulin.eu 及 app.oulin.eu 提供的餐饮 SaaS 软件订阅与使用服务。',
      updatedLabel: `最近更新：${LEGAL_ENTITY.updatedAt}`,
      sections: [
        {
          id: 'objeto',
          heading: '1. 服务范围',
          paragraphs: [
            '本条款适用于通过 oulin.eu 及其子域名（含 app.oulin.eu）向餐饮商家及企业主体提供的 SaaS 软件订阅服务。',
          ],
        },
        {
          id: 'precos',
          heading: '2. 价格、支付与开票',
          paragraphs: [
            '订阅费用（年费或双方约定的其他方案）以欧元（€）计价，并按葡萄牙法定税率计收增值税（IVA，如适用）。',
            '在线支付可通过 ifthenpay 平台完成（以结账页开放的 Multibanco、MB WAY 或银行卡等方式为准）。付款确认后，由 FAINA VAIDOSA, LDA 开具正式发票。',
          ],
        },
        {
          id: 'entrega',
          heading: '3. 交付周期与服务开通条件',
          paragraphs: ['本服务为线上数字 SaaS 软件，软件订阅不涉及实体货物邮寄。'],
          bullets: [
            '账号开通与续费：付款确认后 24 个工作小时内完成线上开通。',
            '服务覆盖地区：葡萄牙及客户运营所在的欧盟地区均可通过网络访问使用。',
            '培训与技术支持：按所选方案通过远程或葡萄牙现场方式提供。',
          ],
        },
        {
          id: 'livre-resolucao',
          heading: '4. 14 天自由解除权说明（Decreto-Lei n.º 24/2014）',
          paragraphs: [
            '依据葡萄牙第 24/2014 号法令第 10 条，远程签约的消费者可在签约之日起 14 个自然日内无需理由行使自由解除权。',
            '如需行使该权利，请发送邮件至 hello@oulin.eu 或致函 Rua Luciano Cordeiro, 88, 6º, 1150-218 Lisboa, Portugal，并注明主体名称及发票信息。',
            '法定例外（第 17 条）：如经客户事先明确同意在冷静期内已开始提供数字服务/内容，自由解除权可在服务履行完毕后终止，或按已提供服务比例结算。纯企业间（B2B）合同按双方约定方案执行。',
          ],
        },
        {
          id: 'ral',
          heading: '5. 消费纠纷替代解决机制（RAL）',
          paragraphs: [
            '依据葡萄牙第 144/2015 号法律，消费者可向消费纠纷仲裁中心申请替代解决（RAL）。',
            `公司所在地对应仲裁机构：${LEGAL_LINKS.cacclName}。`,
          ],
          bullets: [
            `地址：${LEGAL_LINKS.cacclAddress}`,
            `电话：${LEGAL_LINKS.cacclPhone}`,
            `邮箱：${LEGAL_LINKS.cacclEmail}`,
          ],
          links: [
            { label: 'CACCL 官方网站', href: LEGAL_LINKS.cacclUrl, external: true },
            { label: 'Portal do Consumidor（其他 RAL 机构）', href: LEGAL_LINKS.portalConsumidor, external: true },
          ],
        },
        {
          id: 'livro-reclamacoes',
          heading: '6. 电子投诉书（Livro de Reclamações）',
          paragraphs: ['您可通过葡萄牙官方电子投诉书平台提交投诉。'],
          links: [
            {
              label: '打开电子投诉书官方平台',
              href: LEGAL_LINKS.livroReclamacoes,
              external: true,
            },
          ],
        },
        {
          id: 'lei',
          heading: '7. 适用法律与管辖',
          paragraphs: ['本条款受葡萄牙法律管辖；在不损害强制性消费者保护规定的前提下，相关争议由里斯本法院管辖。'],
        },
      ],
    },
    privacy: {
      title: '隐私与数据保护政策（RGPD）',
      subtitle: '说明 FAINA VAIDOSA, LDA 如何依据欧盟《通用数据保护条例》（RGPD）及葡萄牙法律处理个人数据。',
      updatedLabel: `最近更新：${LEGAL_ENTITY.updatedAt}`,
      sections: [
        {
          id: 'responsavel',
          heading: '1. 数据控制者',
          paragraphs: [
            'oulin.eu 及 app.oulin.eu 的数据控制者为 FAINA VAIDOSA, LDA（NIF 519655290），地址：Rua Luciano Cordeiro, 88, 6º, 1150-218 Lisboa, Portugal。',
            '联系方式：hello@oulin.eu · +351 925 736 572。',
          ],
        },
        {
          id: 'dados',
          heading: '2. 收集的数据与用途',
          paragraphs: ['我们仅收集提供服务与履行法定义务所必需的数据：'],
          bullets: [
            '商业联系与开户信息（姓名、公司、税号、地址、邮箱、电话），用于账号创建、签约与客服支持。',
            '账单与交易参考信息（金额、交易编号），用于开票与税务合规；敏感支付信息由支付机构（ifthenpay）直接处理。',
            '保障平台运行与安全所必需的技术日志（会话状态、语言偏好、审计日志）。',
          ],
        },
        {
          id: 'base-legal',
          heading: '3. 法律依据与保存期限',
          paragraphs: [
            '数据处理基于履行合同、法定税务义务、平台安全正当利益及必要时的用户同意。数据仅在服务需要及葡萄牙税法要求的期限内保存。',
          ],
        },
        {
          id: 'partilha',
          heading: '4. 委托处理与安全措施',
          paragraphs: [
            '我们不会出售个人数据。仅在履行服务所必需范围内与云托管、数据库、邮件及支付处理方（ifthenpay）共享，并采用 HTTPS/TLS 加密传输与权限控制。',
          ],
        },
        {
          id: 'direitos',
          heading: '5. 数据主体权利',
          paragraphs: [
            '依据 RGPD，您可通过 hello@oulin.eu 申请访问、更正、删除、限制处理、数据可携带或反对处理您的个人数据，也可向葡萄牙数据保护机构（CNPD）提出申诉。',
          ],
          links: [{ label: 'CNPD — 葡萄牙国家数据保护委员会', href: LEGAL_LINKS.cnpdUrl, external: true }],
        },
      ],
    },
  },
};

export function getLegalCopy(lang: LandingLanguage): LegalBundle {
  return lang === 'zh' || lang === 'pt' ? LEGAL_COPY[lang] : LEGAL_COPY.en;
}
