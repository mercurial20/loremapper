import { UnitsSwitch } from '../UnitsSwitch';
import { LanguageSwitch } from '../LanguageSwitch';
import { useTranslation } from 'react-i18next';
import { NewMapFlow } from './NewMapFlow';
import { ViewerStart } from './ViewerStart';
import { Snow } from '../holiday/Snow';

/** First launch: no maps yet in this browser. */
export function WelcomeScreen({ viewer }: { viewer?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="welcome-screen">
      <Snow />
      <div className="welcome-card" role="dialog" aria-label={t('Welcome to Loremapper')}>
        <header>
          <div className="welcome-units">
            <LanguageSwitch />
            <UnitsSwitch />
          </div>
          <h1>{t('Welcome to Loremapper')}</h1>
          <p>{t('Fantasy maps you build like real geography. Everything stays in this browser; nothing is uploaded.')}</p>
        </header>
        {viewer ? <ViewerStart /> : <NewMapFlow />}
      </div>
    </div>
  );
}
