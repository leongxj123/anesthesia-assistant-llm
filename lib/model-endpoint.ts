import { DEFAULT_DEEPSEEK_URL } from './constants';

/** 服务端凭据仅配对部署时指定的模型接口。自定义接口使用该提供商自己的密钥。 */
export function modelEndpoint(body: { apiUrl?: unknown; apiKey?: unknown }) {
  const configured = process.env.DEEPSEEK_API_URL?.trim() || DEFAULT_DEEPSEEK_URL;
  const requested = typeof body.apiUrl === 'string' ? body.apiUrl.trim() : '';
  const explicitKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const apiUrl = requested || configured;
  if (explicitKey) return { apiUrl, apiKey: explicitKey };
  // 默认模型卡片自带官方地址。未填写密钥时遵循部署端的实际地址。
  if (!requested || requested === configured || requested === DEFAULT_DEEPSEEK_URL) {
    return { apiUrl: configured, apiKey: process.env.DEEPSEEK_API_KEY?.trim() || '' };
  }
  return { apiUrl, apiKey: '' };
}
