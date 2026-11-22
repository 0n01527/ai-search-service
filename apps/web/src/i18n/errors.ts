import { useIntl } from 'react-intl';
import { ApiError } from '../api/client';

/** 서버는 코드만 보낸다. 문장은 여기서 카탈로그로 만든다 */
export function useErrorText() {
  const intl = useIntl();
  return (e: unknown) => {
    const code = e instanceof ApiError ? e.code : 'INTERNAL';
    const id = intl.messages[`errors.${code}`] ? `errors.${code}` : 'errors.INTERNAL';
    return intl.formatMessage({ id }, e instanceof ApiError ? e.params : {});
  };
}
