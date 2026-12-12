// TeslaCoil driver for Krittr's public evolution operators.
//
// This file does not include loop.hpp or evaluate.hpp. It does not run BasicEvoRun,
// and it does not score the pointmass-v1 plant. Seed, rank, elite copy, parent
// selection, crossover, mutation, and attempt admission are Krittr's functions.
// The eight coil numbers are a TeslaCoil decode of the genome bytes (dna-fold-v1).
// Fitness is whatever the caller writes. TeslaCoil's Python side writes
// -(tuning error Hz + secondary wire metres) from TeslaForge.
//
// KRITTR_FLIGHT_BUILD is not defined. Flight code is the already-built
// libkrittr_flight.a, reached through the probe declarations.

#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <exception>
#include <memory>
#include <new>
#include <vector>

#include "krittr/build_info.hpp"
#include "krittr_evo/crossover.hpp"
#include "krittr_evo/mutate.hpp"
#include "krittr_evo/rank.hpp"
#include "krittr_evo/seed_genome.hpp"
#include "krittr_evo/select.hpp"

namespace {

constexpr std::int32_t kPopMin = 4;
constexpr std::int32_t kPopMax = 16;
constexpr std::int32_t kGenMin = 1;
constexpr std::int32_t kGenMax = 6;
constexpr std::int32_t kBytesMin = 64;
constexpr std::int32_t kBytesMax = 1024;
constexpr std::int32_t kAttemptsMin = 1;
constexpr std::int32_t kAttemptsMax = 64;
constexpr std::int32_t kDecoderVersion = 7;
constexpr std::size_t kAdmitBytes = 4096U;
constexpr std::int32_t kGradCap = 32768;
constexpr std::size_t kKeyCap = 2097152U;
constexpr std::uint64_t kBaseDisBits = 0x3fc0000000000000ULL;
constexpr std::uint64_t kBaseLobeBits = 0x3fb0000000000000ULL;

struct TcEvolveRequest {
  std::uint64_t run_seed;
  std::int32_t population;
  std::int32_t generations;
  std::int32_t genome_bytes;
  std::int32_t max_attempts;
};

using TcScoreFn = int (*)(const double* params, std::int32_t n, double* tuning_hz, double* wire_m, double* fitness,
                          void* user);

static_assert(sizeof(TcEvolveRequest) == 24, "TcEvolveRequest layout");
static_assert(offsetof(TcEvolveRequest, population) == 8, "TcEvolveRequest layout");

class Buf {
 public:
  Buf(char* data, std::int32_t cap) : data_(data), cap_(cap), used_(0), full_(false) {
    if (data_ != nullptr && cap_ > 0) {
      data_[0] = '\0';
    }
  }

  bool full() const { return full_; }

  void lit(const char* text) {
    if (text == nullptr) {
      full_ = true;
      return;
    }
    const std::size_t n = std::strlen(text);
    if (n > 1000000U) {
      full_ = true;
      return;
    }
    add(text, static_cast<std::int32_t>(n));
  }

  void json_string(const char* text) {
    lit("\"");
    if (text == nullptr) {
      lit("\"");
      return;
    }
    for (const unsigned char* p = reinterpret_cast<const unsigned char*>(text); *p != 0U; ++p) {
      const unsigned char c = *p;
      if (c == '"' || c == '\\') {
        char esc[3] = {'\\', static_cast<char>(c), '\0'};
        lit(esc);
      } else if (c < 0x20U) {
        char hex[8];
        const int wrote = std::snprintf(hex, sizeof hex, "\\u%04x", static_cast<unsigned>(c));
        if (wrote < 0) {
          full_ = true;
          return;
        }
        add(hex, wrote);
      } else {
        const char one[2] = {static_cast<char>(c), '\0'};
        lit(one);
      }
    }
    lit("\"");
  }

  void i32(std::int32_t value) {
    char tmp[16];
    const int wrote = std::snprintf(tmp, sizeof tmp, "%d", static_cast<int>(value));
    if (wrote < 0) {
      full_ = true;
      return;
    }
    add(tmp, wrote);
  }

  void u64(std::uint64_t value) {
    char tmp[32];
    const int wrote = std::snprintf(tmp, sizeof tmp, "%llu", static_cast<unsigned long long>(value));
    if (wrote < 0) {
      full_ = true;
      return;
    }
    add(tmp, wrote);
  }

  void f64(double value) {
    char tmp[64];
    const int wrote = std::snprintf(tmp, sizeof tmp, "%.17g", value);
    if (wrote < 0) {
      full_ = true;
      return;
    }
    add(tmp, wrote);
  }

 private:
  void add(const char* text, std::int32_t n) {
    if (full_ || text == nullptr || n < 0 || data_ == nullptr || cap_ <= 0 || used_ < 0 || used_ >= cap_) {
      full_ = true;
      return;
    }
    const std::int32_t room = cap_ - used_ - 1;
    if (n > room) {
      full_ = true;
      return;
    }
    std::memcpy(data_ + used_, text, static_cast<std::size_t>(n));
    used_ += n;
    data_[used_] = '\0';
  }

  char* data_;
  std::int32_t cap_;
  std::int32_t used_;
  bool full_;
};

bool is_finite_number(double value) {
  std::uint64_t bits = 0U;
  std::memcpy(&bits, &value, sizeof bits);
  return (bits & 0x7FF0000000000000ULL) != 0x7FF0000000000000ULL;
}

double bits_to_double(std::uint64_t bits) {
  double value = 0.0;
  std::memcpy(&value, &bits, sizeof value);
  return value;
}

double unit_of(std::uint32_t lane) {
  return static_cast<double>(lane >> 8) / 16777216.0;
}

double clamp_double(double value, double low, double high) {
  if (value < low) {
    return low;
  }
  if (value > high) {
    return high;
  }
  return value;
}

void fold_phenotype(const krittr::evo::Genome& genome, double params[8]) {
  std::uint32_t lane[8];
  for (int i = 0; i < 8; ++i) {
    lane[i] = 2166136261U ^ (static_cast<std::uint32_t>(i) * 0x9E3779B9U);
  }
  const unsigned char* dna = genome.dna();
  const std::size_t bytes = genome.total_bytes();
  for (std::size_t b = 0; b < bytes; ++b) {
    for (int i = 0; i < 8; ++i) {
      lane[i] ^= dna[b];
      lane[i] *= 16777619U;
    }
  }
  const double u0 = unit_of(lane[0]);
  const double u1 = unit_of(lane[1]);
  const double u2 = unit_of(lane[2]);
  const double u3 = unit_of(lane[3]);
  const double u4 = unit_of(lane[4]);
  const double u5 = unit_of(lane[5]);
  const double u6 = unit_of(lane[6]);
  const double u7 = unit_of(lane[7]);

  params[0] = clamp_double(50.0 + u0 * 150.0, 50.0, 200.0);
  int turns = 800 + static_cast<int>(u1 * 1701.0);
  if (turns < 800) {
    turns = 800;
  }
  if (turns > 2500) {
    turns = 2500;
  }
  params[1] = static_cast<double>(turns);
  int wire_index = static_cast<int>(u2 * 4.0);
  if (wire_index < 0) {
    wire_index = 0;
  }
  if (wire_index > 3) {
    wire_index = 3;
  }
  const double wires[4] = {0.2, 0.3, 0.4, 0.5};
  params[2] = wires[wire_index];
  params[3] = clamp_double(20.0 + u3 * 80.0, 20.0, 100.0);
  params[4] = clamp_double(3.0 + u4 * 12.0, 3.0, 15.0);
  params[5] = clamp_double(2.0 + u5 * 8.0, 2.0, 10.0);
  params[6] = clamp_double(50.0 + u6 * 100.0, 50.0, 150.0);
  const double major_low = params[6] * 2.0 + 50.0;
  if (major_low >= 1000.0) {
    params[7] = 1000.0;
  } else {
    params[7] = clamp_double(major_low + u7 * (1000.0 - major_low), major_low, 1000.0);
  }
}

struct Scored {
  std::int32_t index = 0;
  double fitness = 0.0;
  double tuning_hz = 0.0;
  double wire_m = 0.0;
  double params[8] = {0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0};
};

struct Storage {
  krittr::evo::Genome raw;
  krittr::evo::Genome child;
  krittr::evo::Genome out;
  krittr::evo::MutationScratch list;
  krittr::evo::CrossoverScratch merge;
  std::vector<std::unique_ptr<krittr::evo::Genome>> pop;
  std::vector<std::unique_ptr<krittr::evo::Genome>> next;

  explicit Storage(std::int32_t population)
      : raw(krittr::evo::kMaxOperatorBytes, krittr::evo::kMaxChroms + 8, kGradCap, kKeyCap),
        child(krittr::evo::kMaxOperatorBytes, krittr::evo::kMaxChroms + 8, kGradCap, kKeyCap),
        out(krittr::evo::kMaxOperatorBytes, krittr::evo::kMaxChroms + 8, kGradCap, kKeyCap),
        list(krittr::evo::kMaxOperatorBytes),
        merge(2U * ((krittr::evo::kMaxOperatorBytes - krittr::evo::kJournalStart) / krittr::evo::kJournalEntryBytes)) {
    pop.reserve(static_cast<std::size_t>(population));
    next.reserve(static_cast<std::size_t>(population));
    for (std::int32_t i = 0; i < population; ++i) {
      pop.push_back(std::make_unique<krittr::evo::Genome>(kAdmitBytes, krittr::evo::kMaxChroms, kGradCap, kKeyCap));
      next.push_back(std::make_unique<krittr::evo::Genome>(kAdmitBytes, krittr::evo::kMaxChroms, kGradCap, kKeyCap));
    }
  }
};

void write_params(Buf& buf, const double params[8]) {
  buf.lit("[");
  for (int i = 0; i < 8; ++i) {
    if (i > 0) {
      buf.lit(",");
    }
    buf.f64(params[i]);
  }
  buf.lit("]");
}

void write_row(Buf& buf, std::int32_t generation, const Scored& row) {
  buf.lit("{\"generation\":");
  buf.i32(generation);
  buf.lit(",\"index\":");
  buf.i32(row.index);
  buf.lit(",\"fitness\":");
  buf.f64(row.fitness);
  buf.lit(",\"tuning_hz\":");
  buf.f64(row.tuning_hz);
  buf.lit(",\"wire_m\":");
  buf.f64(row.wire_m);
  buf.lit(",\"params\":");
  write_params(buf, row.params);
  buf.lit("}");
}

int fail_json(char* out, std::int32_t out_cap, int code, const char* json_body) {
  Buf buf(out, out_cap);
  buf.lit(json_body);
  if (buf.full()) {
    const char* short_body = "{\"ok\":false,\"code\":\"buffer\"}";
    if (out != nullptr && out_cap > static_cast<std::int32_t>(std::strlen(short_body))) {
      std::memcpy(out, short_body, std::strlen(short_body) + 1U);
    } else if (out != nullptr && out_cap > 0) {
      out[0] = '\0';
    }
    return 5;
  }
  return code;
}

const char* fp_name(krittr::FpEnvStatus status) {
  if (status == krittr::FpEnvStatus::Ok) {
    return "ok";
  }
  if (status == krittr::FpEnvStatus::FlushToZeroEnabled) {
    return "flush_to_zero";
  }
  if (status == krittr::FpEnvStatus::DenormalsAreZeroEnabled) {
    return "denormals_are_zero";
  }
  if (status == krittr::FpEnvStatus::RoundingModeNotNearest) {
    return "rounding_not_nearest";
  }
  return "eval_method_not_double";
}

bool args_ok(const TcEvolveRequest& req) {
  if (req.population < kPopMin || req.population > kPopMax) {
    return false;
  }
  if (req.generations < kGenMin || req.generations > kGenMax) {
    return false;
  }
  if (req.genome_bytes < kBytesMin || req.genome_bytes > kBytesMax) {
    return false;
  }
  if (req.max_attempts < kAttemptsMin || req.max_attempts > kAttemptsMax) {
    return false;
  }
  const std::int32_t seed_bytes = krittr::evo::seed_chromosome_count(req.genome_bytes) * 16;
  return seed_bytes >= kBytesMin && static_cast<std::size_t>(seed_bytes) <= kAdmitBytes;
}

int score_one(TcScoreFn score, void* user, const krittr::evo::Genome& genome, Scored* row) {
  double params[8];
  fold_phenotype(genome, params);
  double tuning = 0.0;
  double wire = 0.0;
  double fitness = 0.0;
  const int rc = score(params, 8, &tuning, &wire, &fitness, user);
  if (rc != 0) {
    return 4;
  }
  if (!is_finite_number(tuning) || !is_finite_number(wire) || !is_finite_number(fitness)) {
    return 4;
  }
  row->tuning_hz = tuning;
  row->wire_m = wire;
  row->fitness = fitness;
  for (int i = 0; i < 8; ++i) {
    row->params[i] = params[i];
  }
  return 0;
}

int breed_next(Storage& store, std::int32_t population, std::uint64_t run_seed, std::int32_t born, std::int32_t max_attempts,
               double prob_dis, double prob_lobe, const double* fitness, char* fault, std::int32_t fault_cap) {
  using namespace krittr::evo;
  std::vector<std::int32_t> order(static_cast<std::size_t>(population));
  std::vector<std::int32_t> rank_of(static_cast<std::size_t>(population));
  rank_population(fitness, population, order.data(), rank_of.data());

  std::vector<double> fit_by_rank(static_cast<std::size_t>(population));
  std::vector<const Genome*> genome_by_rank(static_cast<std::size_t>(population));
  for (std::int32_t r = 0; r < population; ++r) {
    const std::int32_t index = order[static_cast<std::size_t>(r)];
    fit_by_rank[static_cast<std::size_t>(r)] = fitness[index];
    genome_by_rank[static_cast<std::size_t>(r)] = store.pop[static_cast<std::size_t>(index)].get();
  }
  const RankedView view{population, fit_by_rank.data(), genome_by_rank.data()};
  const std::int32_t elites = elite_count(population);

  for (std::int32_t i = 0; i < population; ++i) {
    Genome& slot = *store.next[static_cast<std::size_t>(i)];
    if (i < elites) {
      if (slot.copy_from(*genome_by_rank[static_cast<std::size_t>(i)]) != GenomeStatus::Ok) {
        std::snprintf(fault, static_cast<std::size_t>(fault_cap),
                      "elite copy failed at generation %d index %d", static_cast<int>(born), static_cast<int>(i));
        return 3;
      }
      continue;
    }
    bool admitted = false;
    for (std::int32_t attempt = 0; attempt < max_attempts && !admitted; ++attempt) {
      Stream sel = make_stream(run_seed, static_cast<std::uint64_t>(born), static_cast<std::uint64_t>(i), Purpose::Select,
                               static_cast<std::uint64_t>(attempt));
      Stream cross = make_stream(run_seed, static_cast<std::uint64_t>(born), static_cast<std::uint64_t>(i), Purpose::Crossover,
                                 static_cast<std::uint64_t>(attempt));
      Stream mut = make_stream(run_seed, static_cast<std::uint64_t>(born), static_cast<std::uint64_t>(i), Purpose::Mutate,
                               static_cast<std::uint64_t>(attempt));
      EventList events;
      std::int32_t parent_a = 0;
      std::int32_t parent_b = 0;
      CrossoverCounts counts;
      OpStatus status = select_parents(sel, view, prob_dis, events, &parent_a, &parent_b);
      if (status.ok()) {
        status = crossover(cross, *genome_by_rank[static_cast<std::size_t>(parent_a)],
                           *genome_by_rank[static_cast<std::size_t>(parent_b)], prob_lobe, store.merge, store.raw, store.child,
                           events, &counts);
      }
      if (status.ok() && store.child.chrom_count() == 0) {
        status.precondition = false;
      }
      if (status.ok()) {
        status = mutate_child(mut, store.child, kDecoderVersion, store.list, store.raw, store.out, events);
      }
      bool attempt_ok = false;
      if (status.ok()) {
        attempt_ok = attempt_result(store.out, kAdmitBytes, events, &admitted);
      }
      if (!status.ok() || !attempt_ok) {
        std::snprintf(fault, static_cast<std::size_t>(fault_cap),
                      "operator fault at generation %d index %d attempt %d draw %d genome %d", static_cast<int>(born),
                      static_cast<int>(i), static_cast<int>(attempt), static_cast<int>(status.draw),
                      static_cast<int>(status.genome));
        return 3;
      }
    }
    if (!admitted) {
      std::snprintf(fault, static_cast<std::size_t>(fault_cap),
                    "max_attempts reached at generation %d index %d without an admitted child", static_cast<int>(born),
                    static_cast<int>(i));
      return 3;
    }
    if (slot.copy_from(store.out) != GenomeStatus::Ok) {
      std::snprintf(fault, static_cast<std::size_t>(fault_cap),
                    "admitted child does not fit the population genome at generation %d index %d", static_cast<int>(born),
                    static_cast<int>(i));
      return 3;
    }
  }
  store.pop.swap(store.next);
  return 0;
}

void write_preamble(Buf& buf, const TcEvolveRequest& req) {
  buf.lit("{\"ok\":true,\"operators\":[\"make_seed_genome\",\"rank_population\",\"elite_count\",\"select_parents\","
          "\"crossover\",\"mutate_child\",\"attempt_result\"],\"phenotype\":\"dna-fold-v1\","
          "\"selection_fitness\":\"-(tuning_error_hz + secondary_wire_length_m)\","
          "\"physics\":\"TeslaForge Wheeler/Medhurst/isolated toroid/flat primary\","
          "\"through_basic_evo_run\":false,\"evo_run_plant\":\"pointmass-v1\",\"evo_run_score_rule\":\"goto-v1\","
          "\"decoder_version\":");
  buf.i32(kDecoderVersion);
  buf.lit(",\"flight_compiler_id\":");
  buf.json_string(krittr::compiler_id());
  buf.lit(",\"driver_compiler\":");
  buf.json_string("g++ " __VERSION__);
  buf.lit(",\"fp_environment\":\"ok\",\"run_seed\":");
  buf.u64(req.run_seed);
  buf.lit(",\"population\":");
  buf.i32(req.population);
  buf.lit(",\"generations\":");
  buf.i32(req.generations);
  buf.lit(",\"genome_bytes\":");
  buf.i32(req.genome_bytes);
  buf.lit(",\"max_attempts\":");
  buf.i32(req.max_attempts);
  buf.lit(",\"max_genome_bytes\":");
  buf.u64(kAdmitBytes);
  buf.lit(",\"param_order\":[\"sec_radius_mm\",\"sec_turns\",\"sec_wire_dia_mm\",\"pri_clearance_mm\",\"pri_turns\","
          "\"pri_spacing_mm\",\"top_minor_mm\",\"top_major_mm\"],\"by_generation\":[");
}

int run_evolution(const TcEvolveRequest& req, TcScoreFn score, void* user, char* out, std::int32_t out_cap) {
  Storage store(req.population);
  const double base_dis = bits_to_double(kBaseDisBits);
  const double base_lobe = bits_to_double(kBaseLobeBits);

  for (std::int32_t i = 0; i < req.population; ++i) {
    krittr::evo::Stream stream = krittr::evo::make_stream(req.run_seed, 0U, static_cast<std::uint64_t>(i),
                                                         krittr::evo::Purpose::InitGenome, 0U);
    const krittr::evo::SeedResult seeded =
        krittr::evo::make_seed_genome(req.genome_bytes, stream, store.raw, store.out);
    if (!seeded.ok()) {
      char detail[160];
      std::snprintf(detail, sizeof detail, "seed failed at index %d draw %d genome %d", static_cast<int>(i),
                    static_cast<int>(seeded.draw), static_cast<int>(seeded.genome));
      Buf buf(out, out_cap);
      buf.lit("{\"ok\":false,\"code\":\"operator\",\"detail\":");
      buf.json_string(detail);
      buf.lit("}");
      return buf.full() ? 5 : 3;
    }
    if (store.pop[static_cast<std::size_t>(i)]->copy_from(store.out) != krittr::evo::GenomeStatus::Ok) {
      return fail_json(out, out_cap, 3, "{\"ok\":false,\"code\":\"operator\",\"detail\":\"seed genome does not fit the population\"}");
    }
  }

  std::vector<double> fitness(static_cast<std::size_t>(req.population));
  std::vector<Scored> scored_rows(static_cast<std::size_t>(req.population));
  Scored best;
  std::int32_t best_generation = 0;
  bool have_best = false;
  std::int32_t evaluations = 0;
  krittr::evo::Stagnation stag = krittr::evo::stagnation_start();

  Buf buf(out, out_cap);
  write_preamble(buf, req);

  for (std::int32_t generation = 0; generation < req.generations; ++generation) {
    for (std::int32_t i = 0; i < req.population; ++i) {
      Scored row;
      row.index = i;
      const int scored = score_one(score, user, *store.pop[static_cast<std::size_t>(i)], &row);
      if (scored != 0) {
        return fail_json(out, out_cap, 4, "{\"ok\":false,\"code\":\"score\",\"detail\":\"the coil score callback failed or returned a non-finite number\"}");
      }
      scored_rows[static_cast<std::size_t>(i)] = row;
      fitness[static_cast<std::size_t>(i)] = row.fitness;
      ++evaluations;
      if (!have_best || row.fitness > best.fitness) {
        best = row;
        best_generation = generation;
        have_best = true;
      }
    }
    std::vector<std::int32_t> order(static_cast<std::size_t>(req.population));
    std::vector<std::int32_t> rank_of(static_cast<std::size_t>(req.population));
    krittr::evo::rank_population(fitness.data(), req.population, order.data(), rank_of.data());
    const Scored& generation_best = scored_rows[static_cast<std::size_t>(order[0])];
    if (generation > 0) {
      buf.lit(",");
    }
    write_row(buf, generation, generation_best);
    krittr::evo::stagnation_update(stag, generation_best.fitness);
    if (generation + 1 < req.generations) {
      const double prob_dis = krittr::evo::p_dis(base_dis, stag.counter);
      const double prob_lobe = krittr::evo::p_lobe(base_lobe, stag.counter, kDecoderVersion);
      char fault[240];
      fault[0] = '\0';
      const int bred = breed_next(store, req.population, req.run_seed, generation + 1, req.max_attempts, prob_dis, prob_lobe,
                                  fitness.data(), fault, static_cast<std::int32_t>(sizeof fault));
      if (bred != 0) {
        Buf err(out, out_cap);
        err.lit("{\"ok\":false,\"code\":\"operator\",\"detail\":");
        err.json_string(fault);
        err.lit("}");
        return err.full() ? 5 : bred;
      }
    }
  }

  buf.lit("],\"evaluations\":");
  buf.i32(evaluations);
  buf.lit(",\"best\":");
  if (!have_best) {
    buf.lit("null");
  } else {
    write_row(buf, best_generation, best);
  }
  buf.lit("}");
  return buf.full() ? 5 : 0;
}

}  // namespace

extern "C" {

int tc_krittr_evolve(const TcEvolveRequest* req, TcScoreFn score, void* user, char* out, std::int32_t out_cap) {
  if (req == nullptr || score == nullptr || out == nullptr || out_cap < 64) {
    return fail_json(out, out_cap, 1, "{\"ok\":false,\"code\":\"bad_args\"}");
  }
  if (!args_ok(*req)) {
    return fail_json(out, out_cap, 1,
                     "{\"ok\":false,\"code\":\"bad_args\",\"detail\":\"population 4..16, generations 1..6, genome_bytes 64..1024, max_attempts 1..64\"}");
  }
  const krittr::FpEnvStatus fp = krittr::check_fp_environment();
  if (fp != krittr::FpEnvStatus::Ok) {
    Buf buf(out, out_cap);
    buf.lit("{\"ok\":false,\"code\":\"fp_environment\",\"fp_environment\":");
    buf.json_string(fp_name(fp));
    buf.lit("}");
    return buf.full() ? 5 : 2;
  }
  try {
    return run_evolution(*req, score, user, out, out_cap);
  } catch (const std::bad_alloc&) {
    return fail_json(out, out_cap, 3, "{\"ok\":false,\"code\":\"operator\",\"detail\":\"allocation failed\"}");
  } catch (const std::exception&) {
    return fail_json(out, out_cap, 3, "{\"ok\":false,\"code\":\"operator\",\"detail\":\"unexpected C++ exception\"}");
  }
}

}  // extern "C"
