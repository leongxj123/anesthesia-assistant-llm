/** 听诊器品牌标：避免与「新建」加号混淆 */
export default function BrandMark({
  className = 'h-8 w-8',
  iconClassName = 'size-[22px]',
}: {
  className?: string;
  iconClassName?: string;
}) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white ${className}`}
      aria-hidden
      title="麻醉科会诊助手"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={iconClassName}
      >
        <path d="M6 3H4a1 1 0 0 0-1 1v4a5.5 5.5 0 0 0 11 0V4a1 1 0 0 0-1-1h-2M6 2v2m5-2v2M8.5 13.5v1.8a5.2 5.2 0 0 0 10.4 0V13" />
        <circle cx="18.9" cy="10.5" r="2.5" />
      </svg>
    </div>
  );
}
