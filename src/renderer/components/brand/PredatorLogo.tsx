import React from 'react';
import predatorMarkUrl from '../../assets/predator-mark.png';

export interface PredatorLogoProps {
  variant?: 'mark' | 'lockup';
  size?: number;
  subtitle?: string;
  dirty?: boolean;
  className?: string;
}

export const PredatorLogo: React.FC<PredatorLogoProps> = React.memo(
  ({ variant = 'lockup', size = 28, subtitle, dirty = false, className = '' }) => {
    const mark = (
      <span
        className={`predator-mark-wrap ${className}`.trim()}
        style={{ width: size, height: size }}
      >
        <img
          src={predatorMarkUrl}
          alt="PredatorPaint"
          width={size}
          height={size}
          draggable={false}
          className="predator-mark-img"
        />
      </span>
    );

    if (variant === 'mark') return mark;

    return (
      <div className={`predator-lockup ${className}`.trim()}>
        {mark}
        <div className="predator-wordmark-col">
          <div className="predator-wordmark-row">
            <span className="predator-word-primary">PREDATOR</span>
            <span className="predator-word-accent">PAINT</span>
            {dirty && <span className="predator-dirty-dot" title="Kaydedilmemiş değişiklikler" />}
          </div>
          {subtitle && (
            <div className="predator-wordmark-sub" title={subtitle}>
              {subtitle}
            </div>
          )}
        </div>
      </div>
    );
  }
);
