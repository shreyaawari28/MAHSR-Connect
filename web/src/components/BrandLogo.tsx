import React from 'react';

interface BrandLogoProps {
  /** Badge size in CSS px. */
  size?: number;
  /** Render separate bold uppercase PRAVAHA wordmark next to the symbol. */
  showWordmark?: boolean;
  /** Optional compact subtitle line beneath the wordmark. */
  subtitle?: string;
  /** Wordmark font size in CSS px. */
  wordmarkSize?: number;
  /** Forward-leaning italic treatment matching the approved landing header. */
  italicWordmark?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 38,
  showWordmark = true,
  subtitle,
  wordmarkSize = 18,
  italicWordmark = false,
}) => {
  const iconSize = Math.round(size * 0.56);
  return (
    <div className="pravaha-brand">
      <span
        className="pravaha-logo-badge"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M4 17.5L8.2 6.5H15.8L20 17.5"
            stroke="#E3EED4"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7 13.5H17"
            stroke="#6B9071"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M12 6.5V17.5"
            stroke="#E3EED4"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="12" cy="4" r="1.6" fill="#E3EED4" />
        </svg>
      </span>
      {showWordmark ? (
        <span className="pravaha-brand-text">
          <span
            className={`pravaha-wordmark${italicWordmark ? ' pravaha-wordmark-slanted' : ''}`}
            style={{ fontSize: wordmarkSize }}
          >
            PRAVAHA
          </span>
          {subtitle ? <span className="pravaha-wordmark-sub">{subtitle}</span> : null}
        </span>
      ) : null}
    </div>
  );
};
