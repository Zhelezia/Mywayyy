/**
 * On-demand Chart.js loader.
 * Avoids blocking initial page paint with a ~200KB CDN script until a user
 * actually opens a chart modal.
 */

const CHART_JS_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js';
let chartJsPromise = null;

export function ensureChartJs() {
    if (typeof window !== 'undefined' && typeof window.Chart === 'function') {
        return Promise.resolve(window.Chart);
    }
    if (chartJsPromise) return chartJsPromise;

    chartJsPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = CHART_JS_URL;
        script.async = true;
        script.onload = () => {
            if (typeof window.Chart === 'function') {
                resolve(window.Chart);
            } else {
                chartJsPromise = null;
                reject(new Error('Chart.js loaded without exposing window.Chart'));
            }
        };
        script.onerror = () => {
            chartJsPromise = null;
            reject(new Error('Failed to load Chart.js'));
        };
        document.head.appendChild(script);
    });

    return chartJsPromise;
}
