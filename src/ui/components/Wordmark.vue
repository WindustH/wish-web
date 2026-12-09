<template>
  <!-- Bespoke humanist-geometric Wish wordmark: wide balanced proportions, softly curved W valleys,
       subtle 16.8° angled top cuts on i and h echoing the soaring crane, and a terracotta dot. -->
  <svg class="wordmark" viewBox="0 0 428 122" role="img" aria-label="Wish">
    <path
      class="front"
      d="M4.28 5h25.04l24.5 81.8c0.75 2.6 1.82 2.6 2.57 0L77.25 18.5c3-10 8.13-13.5 14.77-13.5s11.77 3.5 14.77 13.5l20.87 68.3c0.75 2.6 1.82 2.6 2.57 0L154.72 5H179.76l-33.71 99.5c-3.53 10.7-9.31 14.5-17.12 14.5s-13.59-3.8-17.12-14.5L93.41 38.2c-0.75-2.6-2.03-2.6-2.78 0L72.23 104.5c-3.53 10.7-9.31 14.5-17.12 14.5s-13.59-3.8-17.12-14.5Z"
    />
    <path class="front" d="M194.21 41.5L217.75 35v83h-23.54Z" />
    <circle class="dot" cx="206" cy="14" r="12.6" />
    <path
      class="front"
      d="M312.01 50C303.88 39.4 291.25 34 274.78 34c-22.79 0-37.77 10.2-37.77 25.5 0 14.2 10.91 21.8 33.81 25.7 14.45 2.5 22.58 4.9 22.58 11.2 0 6.4-7.28 10-18.94 10-12.84 0-21.94-4.4-27.82-13.2L231.98 103c8.99 11.6 23.22 17 42.8 17 25.04 0 41.41-10.8 41.41-26 0-15-11.24-22.8-35.42-27-13.91-2.4-21.83-4.7-21.83-10 0-6 6.21-9.4 16.05-9.4 10.49 0 18.4 3.6 23.54 11Z"
    />
    <path
      class="front"
      d="M332.77 7.5L356.31 1v48c7.28-9.8 18.4-15 32.31-15 21.72 0 35.1 12 35.1 33.5V118h-23.54V69.8c0-13-7.7-19.8-20.54-19.8-13.91 0-23.33 8.2-23.33 21.8V118h-23.54Z"
    />
  </svg>
</template>

<style scoped>
.wordmark {
  display: block;
  width: auto;
}
.front {
  fill: currentColor;
}
.dot {
  fill: #c45635;
}
:global(html[data-theme='dark']) .dot {
  fill: #df947a;
}
</style>
