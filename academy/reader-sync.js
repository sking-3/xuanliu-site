(() => {
  const archive = document.querySelector('[data-academy-posts]');
  if (!archive) return;
  const path = archive.dataset.academyPosts;
  if (!/^data\/[a-z0-9_-]+_tweets\.json$/.test(path)) return;

  const search = archive.querySelector('#academy-post-search');
  const results = archive.querySelector('#archiveResults');
  const status = archive.querySelector('#archiveStatus');
  const more = archive.querySelector('#academy-post-more');
  const pageSize = 12;
  let posts;
  let loading;
  let limit = pageSize;

  function render() {
    const query = search.value.trim().toLowerCase();
    const matches = query ? posts.filter(post => post.search.includes(query)) : posts;
    results.replaceChildren();
    for (const {post, text} of matches.slice(0, limit)) {
      const article = document.createElement('article');
      article.className = 'tweet-card';
      const heading = document.createElement('p');
      heading.textContent = [post.date, post.topicTitle].filter(Boolean).join(' · ');
      const body = document.createElement('p');
      body.textContent = text;
      article.append(heading, body);

      const images = Array.isArray(post.local_images) ? post.local_images : [];
      for (const path of images) {
        if (typeof path !== 'string' || !/^images\/[\w.-]+\.(?:jpe?g|png|webp|gif)$/i.test(path)) continue;
        const img = document.createElement('img');
        img.src = path;
        img.loading = 'lazy';
        img.alt = '原文配图';
        article.append(img);
      }
      if (typeof post.tweetUrl === 'string'
          && /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/[a-zA-Z0-9_]+\/status\/\d+(?:[?#].*)?$/.test(post.tweetUrl)) {
        const link = document.createElement('a');
        link.href = post.tweetUrl;
        link.textContent = '查看原帖';
        link.rel = 'noopener';
        link.target = '_blank';
        article.append(link);
      }
      results.append(article);
    }
    status.textContent = matches.length
      ? `显示 ${Math.min(limit, matches.length)} / ${matches.length} 条原文`
      : '没有符合关键词的原文。';
    more.hidden = limit >= matches.length;
  }

  async function read() {
    if (posts) {
      render();
      return;
    }
    if (loading) return;
    loading = true;
    status.textContent = '正在读取原文档案…';
    try {
      const response = await fetch(path, {cache: 'no-cache'});
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('原文档案格式已变更');
      posts = data.filter(post => post && typeof post.text === 'string').map(post => ({
        post,
        text: post.text,
        search: [post.text, post.date, post.topicTitle].join(' ').toLowerCase()
      }));
      render();
    } catch {
      status.textContent = '原文档案暂时无法读取，可重新提交搜索。';
      posts = undefined;
    } finally {
      loading = false;
    }
  }

  function searchPosts() {
    limit = pageSize;
    read();
  }
  search.form.addEventListener('submit', event => {
    event.preventDefault();
    searchPosts();
  });
  search.addEventListener('input', searchPosts);
  more.addEventListener('click', () => {
    limit += pageSize;
    render();
  });

  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    read();
  }, {rootMargin: '200px'});
  observer.observe(archive);
})();
