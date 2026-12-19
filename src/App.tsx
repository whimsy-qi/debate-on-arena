import { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { AuthGate } from './components/AuthGate';
import { LobbyView } from './components/LobbyView';
import { ArenaView } from './components/ArenaView';
import { ReportView } from './components/ReportView';
import { CareerView } from './components/CareerView';
import { AGENT_MAP } from './data/agents';
import { fetchCurrentUser, logoutAccount } from './services/auth';
import { loadApiConfig } from './services/llm';
import {
  buildSavedMatchRecord,
  deleteMatchRecord,
  fetchMatchHistory,
  saveMatchRecord,
} from './services/history';
import { soundEngine } from './utils/sound';
import type {
  AgentId,
  AgentProfile,
  ApiConfig,
  ArenaThemeId,
  AudioMode,
  AuthUser,
  FinalReport,
  MatchParticipant,
  SavedMatchRecord,
  ScreenMode,
  Side,
  SpeechLengthMode,
  SpeechTurn,
  TopicItem,
} from './types/debate';

interface ActiveMatchSetup {
  matchId: number;
  topic: TopicItem;
  playerSide: Side;
  teammateId: AgentId;
  opponentIds: [AgentId, AgentId];
  participants: MatchParticipant[];
}

function buildParticipants(
  playerSide: Side,
  teammateId: AgentId,
  opponentIds: [AgentId, AgentId],
  playerDisplayName: string
): MatchParticipant[] {
  const teammate = AGENT_MAP[teammateId];
  const opp1 = AGENT_MAP[opponentIds[0]];
  const opp2 = AGENT_MAP[opponentIds[1]];
  const oppSide: Side = playerSide === 'pro' ? 'con' : 'pro';

  const makeAgentSeat = (
    agent: AgentProfile,
    side: Side,
    seatLabel: string
  ): MatchParticipant => ({
    id: agent.id,
    name: agent.name,
    codename: agent.codename,
    archetype: agent.archetype,
    side,
    seatLabel,
    isHuman: false,
    mood: 'calm',
    crackedRoundsLeft: 0,
    mvpVotes: 0,
    agentProfile: agent,
  });

  const playerTeam: MatchParticipant[] = [
    makeAgentSeat(teammate, playerSide, playerSide === 'pro' ? '正一' : '反一'),
    {
      id: 'player',
      name: playerDisplayName || '你',
      codename: '王牌辩手',
      archetype: '人类主辩',
      side: playerSide,
      seatLabel: playerSide === 'pro' ? '正二' : '反二',
      isHuman: true,
      mood: 'calm',
      crackedRoundsLeft: 0,
      mvpVotes: 0,
    },
  ];

  const oppTeam: MatchParticipant[] = [
    makeAgentSeat(opp1, oppSide, oppSide === 'pro' ? '正一' : '反一'),
    makeAgentSeat(opp2, oppSide, oppSide === 'pro' ? '正二' : '反二'),
  ];

  return playerSide === 'pro' ? [...playerTeam, ...oppTeam] : [...oppTeam, ...playerTeam];
}

function prefKey(userId: string, name: string): string {
  return `debate_on_pref_${userId}_${name}`;
}

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  const [theme, setTheme] = useState<ArenaThemeId>('studio');
  const [lengthMode, setLengthMode] = useState<SpeechLengthMode>('deep');
  const [audioMode, setAudioMode] = useState<AudioMode>('silent');

  const [soundOn, setSoundOn] = useState(true);
  const [apiConfig] = useState<ApiConfig>(() => loadApiConfig());

  const [screen, setScreen] = useState<ScreenMode>('lobby');
  const [returnScreen, setReturnScreen] = useState<Exclude<ScreenMode, 'career'>>('lobby');
  const [lobbyStep, setLobbyStep] = useState<1 | 2 | 3 | 4>(1);
  const [lobbyResetKey, setLobbyResetKey] = useState(0);
  const [matchHistory, setMatchHistory] = useState<SavedMatchRecord[]>([]);
  const [matchSetup, setMatchSetup] = useState<ActiveMatchSetup | null>(null);
  const [finalReport, setFinalReport] = useState<{
    report: FinalReport;
    participants: MatchParticipant[];
    history: SpeechTurn[];
  } | null>(null);

  // Restore logged-in user session on boot
  useEffect(() => {
    fetchCurrentUser()
      .then((u) => setCurrentUser(u))
      .catch(() => setCurrentUser(null))
      .finally(() => setAuthLoading(false));
  }, []);

  // Load strictly per-user preferences & isolated match history whenever currentUser changes
  useEffect(() => {
    if (!currentUser) {
      setMatchHistory([]);
      return;
    }

    const savedTheme = localStorage.getItem(prefKey(currentUser.id, 'theme'));
    if (savedTheme === 'studio' || savedTheme === 'roundtable' || savedTheme === 'parliament') {
      setTheme(savedTheme);
    } else {
      setTheme('studio');
    }

    const savedLen = localStorage.getItem(prefKey(currentUser.id, 'length'));
    setLengthMode(savedLen === 'fast' ? 'fast' : 'deep');

    const savedAudio = localStorage.getItem(prefKey(currentUser.id, 'audio'));
    setAudioMode(savedAudio === 'mic' ? 'mic' : 'silent');

    let active = true;
    fetchMatchHistory(currentUser.id)
      .then((records) => {
        if (active) setMatchHistory(records);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [currentUser]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    if (currentUser) {
      localStorage.setItem(prefKey(currentUser.id, 'theme'), theme);
    }
  }, [theme, currentUser]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(prefKey(currentUser.id, 'length'), lengthMode);
    }
  }, [lengthMode, currentUser]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(prefKey(currentUser.id, 'audio'), audioMode);
    }
  }, [audioMode, currentUser]);

  const handleToggleSound = () => {
    setSoundOn((prev) => {
      const next = !prev;
      soundEngine.enabled = next;
      return next;
    });
  };

  const handleAuthenticated = (user: AuthUser) => {
    setScreen('lobby');
    setLobbyStep(1);
    setMatchSetup(null);
    setFinalReport(null);
    setLobbyResetKey((k) => k + 1);
    setCurrentUser(user);
  };

  const handleLogout = async () => {
    await logoutAccount();
    setCurrentUser(null);
    setMatchHistory([]);
    setMatchSetup(null);
    setFinalReport(null);
    setScreen('lobby');
    setLobbyStep(1);
    setLobbyResetKey((k) => k + 1);
  };

  const handleStartMatch = (payload: {
    topic: TopicItem;
    playerSide: Side;
    teammateId: AgentId;
    opponentIds: [AgentId, AgentId];
  }) => {
    if (!currentUser) return;
    const participants = buildParticipants(
      payload.playerSide,
      payload.teammateId,
      payload.opponentIds,
      currentUser.displayName
    );
    setMatchSetup({
      matchId: Date.now(),
      ...payload,
      participants,
    });
    setFinalReport(null);
    setScreen('arena');
  };

  const handleFinishReport = (
    report: FinalReport,
    participants: MatchParticipant[],
    history: SpeechTurn[]
  ) => {
    setFinalReport({ report, participants, history });
    setScreen('report');

    if (matchSetup && currentUser) {
      const record = buildSavedMatchRecord({
        id: `match-${matchSetup.matchId}`,
        topic: matchSetup.topic,
        theme,
        lengthMode,
        audioMode,
        playerSide: matchSetup.playerSide,
        participants,
        history,
        report,
      });
      saveMatchRecord(currentUser.id, record)
        .then(setMatchHistory)
        .catch(() => {});
    }
  };

  const handleOpenCareer = () => {
    if (screen === 'career') {
      setScreen(returnScreen);
      return;
    }
    setReturnScreen(screen === 'report' ? 'report' : 'lobby');
    setScreen('career');
  };

  const handleDeleteRecord = (id: string) => {
    if (!currentUser) return;
    deleteMatchRecord(currentUser.id, id)
      .then(setMatchHistory)
      .catch(() => {});
  };

  const handleRematch = () => {
    if (!matchSetup) return;
    handleStartMatch({
      topic: matchSetup.topic,
      playerSide: matchSetup.playerSide,
      teammateId: matchSetup.teammateId,
      opponentIds: matchSetup.opponentIds,
    });
  };

  const handleBackToLobby = () => {
    setScreen('lobby');
    setLobbyStep(1);
    setLobbyResetKey((k) => k + 1);
  };

  if (authLoading) {
    return (
      <div className="arena-backdrop flex min-h-screen items-center justify-center">
        <div className="text-center">
          <div className="font-display text-lg font-black">开辩！DEBATE ON!</div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            正在加载辩手身份...
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthGate theme={theme} onAuthenticated={handleAuthenticated} />;
  }

  const showVenueSwitcher = screen !== 'lobby' || lobbyStep === 4;

  return (
    <div className="arena-backdrop min-h-screen">
      <TopBar
        theme={theme}
        onThemeChange={setTheme}
        soundOn={soundOn}
        onToggleSound={handleToggleSound}
        screen={screen}
        showVenueSwitcher={showVenueSwitcher}
        user={currentUser}
        matchCount={matchHistory.length}
        onOpenCareer={handleOpenCareer}
        onLogout={handleLogout}
        onBackToLobby={handleBackToLobby}
      />

      {screen === 'lobby' && (
        <LobbyView
          key={`${currentUser.id}-${lobbyResetKey}`}
          theme={theme}
          onThemeChange={setTheme}
          lengthMode={lengthMode}
          onLengthModeChange={setLengthMode}
          audioMode={audioMode}
          onAudioModeChange={setAudioMode}
          apiConfig={apiConfig}
          step={lobbyStep}
          onStepChange={setLobbyStep}
          onStartMatch={handleStartMatch}
        />
      )}

      {screen === 'arena' && matchSetup && (
        <ArenaView
          key={`${currentUser.id}-${matchSetup.matchId}`}
          theme={theme}
          lengthMode={lengthMode}
          onLengthModeChange={setLengthMode}
          audioMode={audioMode}
          onAudioModeChange={setAudioMode}
          topic={matchSetup.topic}
          initialParticipants={matchSetup.participants}
          apiConfig={apiConfig}
          onFinishReport={handleFinishReport}
        />
      )}

      {screen === 'report' && matchSetup && finalReport && (
        <ReportView
          theme={theme}
          topic={matchSetup.topic}
          playerSide={matchSetup.playerSide}
          participants={finalReport.participants}
          report={finalReport.report}
          onRematch={handleRematch}
          onOpenCareer={handleOpenCareer}
          onBackToLobby={handleBackToLobby}
        />
      )}

      {screen === 'career' && (
        <CareerView
          theme={theme}
          user={currentUser}
          records={matchHistory}
          apiConfig={apiConfig}
          onDeleteRecord={handleDeleteRecord}
          onBack={() => setScreen(returnScreen)}
        />
      )}
    </div>
  );
}
