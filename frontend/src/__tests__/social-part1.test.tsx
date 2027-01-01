import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HelpView } from '../components/HelpView';
import { SocialFeed } from '../components/social/SocialFeed';
import {
  blockMockUser,
  createMockSocialPost,
  listMockModerationQueue,
  listMockSocialPosts,
  listMockSupportMessages,
  moderateMockPost,
  reportMockPost,
  resolveMockSupportMessage,
  searchMockGifs,
  submitMockSupportMessage,
  toggleMockLike,
  toggleMockSave,
} from '../social/socialStore';
import { SOCIAL_MAX_POST_LEN } from '../social/socialTypes';

describe('Part 1: Reusable Social, GIFs, Moderation & Help', () => {
  test('supports comments, replies, GIFs, optional position badges, likes, saves, and blocking', () => {
    const gifs = searchMockGifs('clutch', 4);
    expect(gifs.length > 0).toBe(true);

    const created = createMockSocialPost({
      viewerId: 'u-test-a',
      viewerHandle: 'alice.test',
      targetType: 'market',
      targetId: 'm-social-1',
      targetTitle: 'Test Market',
      body: 'Big move coming!',
      gif: gifs[0],
      positions: [{ marketId: 'm-social-1', label: 'Yes · Test Market', side: 'yes', contracts: 5 }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const tooLong = createMockSocialPost({
      viewerId: 'u-test-a',
      viewerHandle: 'alice.test',
      targetType: 'market',
      targetId: 'm-social-1',
      body: 'x'.repeat(SOCIAL_MAX_POST_LEN + 10),
    });
    expect(tooLong.ok).toBe(false);

    const reply = createMockSocialPost({
      viewerId: 'u-test-b',
      viewerHandle: 'bob.test',
      targetType: 'market',
      targetId: 'm-social-1',
      parentId: created.post.id,
      body: 'Agreed!',
    });
    expect(reply.ok).toBe(true);

    expect(toggleMockLike('u-test-b', created.post.id)).toBe(true);
    expect(toggleMockSave('u-test-b', created.post.id)).toBe(true);

    const visibleBeforeBlock = listMockSocialPosts({
      viewerId: 'u-test-b',
      scope: 'event',
      targetType: 'market',
      targetId: 'm-social-1',
    });
    expect(visibleBeforeBlock.some((p) => p.id === created.post.id)).toBe(true);
    const match = visibleBeforeBlock.find((p) => p.id === created.post.id)!;
    expect(match.likedByMe).toBe(true);
    expect(match.savedByMe).toBe(true);
    expect(match.replies.length).toBe(1);
    expect(match.gifUrl).toBeTruthy();

    blockMockUser('u-test-b', 'u-test-a');
    const visibleAfterBlock = listMockSocialPosts({
      viewerId: 'u-test-b',
      scope: 'event',
      targetType: 'market',
      targetId: 'm-social-1',
    });
    expect(visibleAfterBlock.some((p) => p.id === created.post.id)).toBe(false);
  });

  test('supports report -> admin moderation queue (hide, restore, suspend) with audit log', () => {
    const p = createMockSocialPost({
      viewerId: 'u-mod-author',
      viewerHandle: 'spammer.test',
      targetType: 'nba_game',
      targetId: 'g-mod-1',
      body: 'spam message',
    });
    expect(p.ok).toBe(true);
    if (!p.ok) return;

    const rep = reportMockPost({
      post: p.post,
      reporterHandle: 'reporter.test',
      reason: 'Spam promotion',
    });
    expect(rep.ok).toBe(true);
    if (!rep.ok) return;

    moderateMockPost({
      postId: p.post.id,
      reportId: rep.reportId,
      action: 'hide',
      actor: 'admin.test',
      reason: 'Confirmed spam',
    });
    expect(
      listMockSocialPosts({
        viewerId: 'u-viewer',
        scope: 'event',
        targetType: 'nba_game',
        targetId: 'g-mod-1',
      }).some((x) => x.id === p.post.id)
    ).toBe(false);

    moderateMockPost({
      postId: p.post.id,
      reportId: rep.reportId,
      action: 'restore',
      actor: 'admin.test',
      reason: 'False positive',
    });
    expect(
      listMockSocialPosts({
        viewerId: 'u-viewer',
        scope: 'event',
        targetType: 'nba_game',
        targetId: 'g-mod-1',
      }).some((x) => x.id === p.post.id)
    ).toBe(true);

    moderateMockPost({
      postId: p.post.id,
      action: 'suspend',
      authorId: 'u-mod-author',
      actor: 'admin.test',
      reason: 'Repeat abuse',
      days: 7,
    });
    const blockedPost = createMockSocialPost({
      viewerId: 'u-mod-author',
      viewerHandle: 'spammer.test',
      targetType: 'nba_game',
      targetId: 'g-mod-1',
      body: 'should fail',
    });
    expect(blockedPost.ok).toBe(false);

    const queue = listMockModerationQueue();
    expect(queue.auditLog.length >= 3).toBe(true);
  });

  test('supports HelpView in EN/FR/RW and support messages reaching Admin inbox', () => {
    const enHtml = renderToStaticMarkup(
      <HelpView locale="en" viewerId="u-1" viewerHandle="t" isSignedIn onBack={() => {}} />
    );
    const frHtml = renderToStaticMarkup(
      <HelpView locale="fr" viewerId="u-1" viewerHandle="t" isSignedIn onBack={() => {}} />
    );
    const rwHtml = renderToStaticMarkup(
      <HelpView locale="rw" viewerId="u-1" viewerHandle="t" isSignedIn onBack={() => {}} />
    );
    expect(enHtml).toContain('Help Center');
    expect(frHtml).toContain('Centre d&#x27;aide');
    expect(rwHtml).toContain('Ubufasha');

    const sent = submitMockSupportMessage({
      userId: 'u-sup-1',
      userHandle: 'trader.rw',
      topic: 'moderation',
      subject: 'Need review',
      body: 'Please check this thread for misleading resolution notes.',
      locale: 'rw',
    });
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;

    resolveMockSupportMessage({
      id: sent.message.id,
      status: 'resolved',
      adminNote: 'Reviewed and handled.',
      actor: 'admin.test',
    });
    const stored = listMockSupportMessages('u-sup-1').find((m) => m.id === sent.message.id);
    expect(stored?.status).toBe('resolved');
    expect(stored?.adminNote).toBe('Reviewed and handled.');
  });

  test('renders reusable SocialFeed matching existing mock structure', () => {
    const html = renderToStaticMarkup(
      <SocialFeed
        targetType="market"
        targetId="m-render-1"
        targetTitle="Render Check"
        viewerId="u-render"
        viewerHandle="render.user"
        isSignedIn
      />
    );
    expect(html).toContain('social');
    expect(html).toContain('activity');
    expect(html).toContain('This event');
    expect(html).toContain('All');
    expect(html).toContain('GIF');
    expect(html).toContain('Add a position');
    expect(html).toContain('Post');
    expect(html).toContain('Live chat');
  });

  test('validates KLIPY/Tenor/Giphy HTTPS GIF URLs and rejects unsafe URLs', async () => {
    const { buildDirectGifItem, isSafeGifUrl } = await import('../social/gifCatalog');
    expect(isSafeGifUrl('https://static.klipy.com/ii/abc/test.gif')).toBe(true);
    expect(isSafeGifUrl('https://media.tenor.com/xyz/test.gif')).toBe(true);
    expect(isSafeGifUrl('https://evil.example.com/payload.gif')).toBe(false);
    expect(isSafeGifUrl('javascript:alert(1)')).toBe(false);
    const built = buildDirectGifItem('https://media.giphy.com/media/123/giphy.gif');
    expect(built?.provider).toBe('giphy');
    expect(buildDirectGifItem('https://evil.example.com/x.gif')).toBe(null);
  });

  test('supports public chat rooms, leaderboard privacy opt-in, profile bio, and clickable combo cards', async () => {
    const {
      createMockChatRoom,
      getMockLeaderboardOptIn,
      getMockProfile,
      listMockChatRooms,
      listMockLeaderboard,
      setMockLeaderboardOptIn,
      toggleMockJoinRoom,
      updateMockProfileBio,
    } = await import('../social/socialStore');
    const { ComboEmbedCard, SafeMentionText } = await import('../components/social/PositionEmbedCard');

    const roomsBefore = listMockChatRooms('u-hub-1');
    expect(roomsBefore.length > 0).toBe(true);
    expect(toggleMockJoinRoom('u-hub-1', roomsBefore[0].id)).toBe(true);

    const createdRoom = createMockChatRoom({
      viewerId: 'u-hub-1',
      viewerHandle: 'hub.tester',
      name: 'Kigali Traders Club',
      category: 'Economy',
      description: 'CPI and rate talks',
    });
    expect(createdRoom.ok).toBe(true);

    expect(getMockLeaderboardOptIn('u-hub-1')).toBe(false);
    const lbBefore = listMockLeaderboard({
      viewerId: 'u-hub-1',
      viewerHandle: 'hub.tester',
      timeframe: '7d',
      category: 'All categories',
      sort: 'profit',
    });
    expect(lbBefore.some((r) => r.userId === 'u-hub-1')).toBe(false);

    setMockLeaderboardOptIn('u-hub-1', true);
    const lbAfter = listMockLeaderboard({
      viewerId: 'u-hub-1',
      viewerHandle: 'hub.tester',
      timeframe: '7d',
      category: 'All categories',
      sort: 'profit',
    });
    expect(lbAfter.some((r) => r.userId === 'u-hub-1')).toBe(true);

    updateMockProfileBio('u-hub-1', 'Trading macro & hoops');
    expect(getMockProfile('u-hub-1', 'hub.tester', 'u-hub-1').bio).toBe('Trading macro & hoops');

    const hydro = getMockProfile('u-hub-1', 'HydroParlay', 'u-hydro');
    expect((hydro.comboPositions?.length ?? 0) > 0).toBe(true);

    const comboHtml = renderToStaticMarkup(
      <ComboEmbedCard combo={hydro.comboPositions![0]} variant="profile" />
    );
    expect(comboHtml).toContain('6 MARKETS COMBO');
    expect(comboHtml).toContain('PHX Suns to win');
    expect(comboHtml).toContain('Show 6 markets');

    const mentionHtml = renderToStaticMarkup(
      <SafeMentionText text="Nice call @HydroParlay <script>alert(1)</script>" />
    );
    expect(mentionHtml).toContain('@HydroParlay');
    expect(mentionHtml.includes('<script>')).toBe(false);
  });

  test('renders SocialHubView tabs and RequestMarketModal wizard', async () => {
    const { SocialHubView } = await import('../components/social/SocialHubView');
    const { RequestMarketModal } = await import('../components/social/RequestMarketModal');
    const { createInitialState } = await import('../engine');

    const mockState = createInitialState();
    const feedHtml = renderToStaticMarkup(
      <SocialHubView state={mockState} locale="en" initialTab="feed" />
    );
    expect(feedHtml).toContain('Social');
    expect(feedHtml).toContain('Recommended for you');
    expect(feedHtml).toContain('Request market');
    expect(feedHtml).toContain('5 MARKETS COMBO');

    const chatsHtml = renderToStaticMarkup(
      <SocialHubView state={mockState} locale="en" initialTab="chats" />
    );
    expect(chatsHtml).toContain('Join a public chat');
    expect(chatsHtml).toContain('Nothing here yet');

    const lbHtml = renderToStaticMarkup(
      <SocialHubView state={mockState} locale="en" initialTab="leaderboard" />
    );
    expect(lbHtml).toContain('Leaderboard');
    expect(lbHtml).toContain('Your profile is private');
    expect(lbHtml).toContain('Join leaderboard');

    const modalHtml = renderToStaticMarkup(
      <RequestMarketModal
        open
        onClose={() => {}}
        state={mockState}
        onStateChange={() => {}}
      />
    );
    expect(modalHtml).toContain('TITLE');
    expect(modalHtml).toContain('CASE');
    expect(modalHtml).toContain('SETTLEMENT');
    expect(modalHtml).toContain('Request market');
    expect(modalHtml).toContain('Market title');
    expect(modalHtml).toContain('Cancel');
    expect(modalHtml).toContain('Next');
    expect(modalHtml).toContain('Community');

    const browseState = {
      ...mockState,
      suggestions: [
        {
          id: 'sug_1',
          question: 'Will BNR cut the CBR rate next quarter?',
          description: 'Major macro catalyst for Rwandan borrowers and investors.',
          category: 'Economy' as const,
          resolutionSource: 'https://www.bnr.rw',
          determinationCriteria: 'Resolves YES if BNR announces a rate cut.',
          submitterId: 'u_other',
          submitterName: 'Trader Two',
          status: 'submitted' as const,
          interestCount: 4,
          createdAt: Date.now() - 60_000,
          updatedAt: Date.now() - 60_000,
        },
      ],
    };
    const browseHtml = renderToStaticMarkup(
      <RequestMarketModal
        open
        onClose={() => {}}
        state={browseState}
        initialView="browse"
        onStateChange={() => {}}
      />
    );
    expect(browseHtml).toContain('Community requests (1)');
    expect(browseHtml).toContain('Will BNR cut the CBR rate next quarter?');
    expect(browseHtml).toContain('Most supported');
    expect(browseHtml).toContain('Details &amp; history');

    const { submitSuggestion } = await import('../suggestions');
    const signedInState = {
      ...mockState,
      user: { ...mockState.user, signedIn: true, id: 'u1', name: 'Trader One' },
    };
    expect(
      submitSuggestion(signedInState, {
        question: 'Will Kigali host BAL Finals 2029?',
        description: 'Major regional basketball event in Kigali.',
        category: 'Sports',
        determinationCriteria: 'Resolves YES if official schedule confirms Kigali.',
        closingDate: '2029-05-30',
      }).ok
    ).toBe(false);
    expect(
      submitSuggestion(signedInState, {
        question: 'Will Kigali host BAL Finals 2029?',
        description: 'Major regional basketball event in Kigali.',
        category: 'Sports',
        determinationCriteria: 'Resolves YES if official schedule confirms Kigali.',
        resolutionSource: 'https://bal.nba.com',
      }).ok
    ).toBe(false);
    expect(
      submitSuggestion(signedInState, {
        question: 'Will Kigali host BAL Finals 2029?',
        description: 'Major regional basketball event in Kigali.',
        category: 'Sports',
        determinationCriteria: 'Resolves YES if official schedule confirms Kigali.',
        resolutionSource: 'https://bal.nba.com',
        closingDate: '2029-05-30',
      }).ok
    ).toBe(true);
  });
});
