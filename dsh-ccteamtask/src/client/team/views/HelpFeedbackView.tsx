import React, { useState } from 'react';
import type { Identity } from '../../auth/tokenStore';
import { HelpPanel } from './HelpPanel';
import { FeedbackPanel } from './FeedbackPanel';

interface Props {
  identity: Identity;
  online: boolean;
}

type Section = 'help' | 'feedback';

export function HelpFeedbackView({ identity, online }: Props) {
  const [section, setSection] = useState<Section>('help');

  return (
    <div className="tm-page">
      <div className="tl-toolbar">
        <strong>帮助与反馈</strong>
        <span className="tm-muted">查看使用帮助、提交问题与建议</span>
        <span className="tl-grow" />
        <span className={online ? 'tm-muted' : 'tm-banner--warn'}>{online ? '在线' : '离线只读'}</span>
      </div>
      <div className="tm-subtabs">
        <button
          className={'tl-btn' + (section === 'help' ? ' tl-btn--active' : '')}
          onClick={() => setSection('help')}
        >
          帮助
        </button>
        <button
          className={'tl-btn' + (section === 'feedback' ? ' tl-btn--active' : '')}
          onClick={() => setSection('feedback')}
        >
          反馈
        </button>
      </div>
      {section === 'help' ? (
        <HelpPanel identity={identity} online={online} />
      ) : (
        <FeedbackPanel identity={identity} online={online} />
      )}
    </div>
  );
}
