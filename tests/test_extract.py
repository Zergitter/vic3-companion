"""Test des Extraktors gegen ein kleines Datei-Abbild im Paradox-Format.  python -m unittest discover tests"""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import extract_gamedata as ex  # noqa: E402

FILES = {
    "common/goods/00_goods.txt": 'iron = { cost = 40 category = industrial traded_quantity = 5 }\ncoal = { cost = 30 }\nsteel = { cost = 50 }\ntools = { cost = 40 }\n',
    "common/production_methods/steel.txt": """
# Kommentar
pm_blister_steel_process = {
	texture = "gfx/x.dds"
	unlocking_technologies = { steelworking }
	building_modifiers = {
		workforce_scaled = { goods_input_iron_add = 40 goods_input_coal_add = 30 goods_output_steel_add = 65 }
		level_scaled = { building_employment_laborers_add = 3000 }
	}
}
pm_bessemer_process = {
	unlocking_technologies = { bessemer_process }
	building_modifiers = { workforce_scaled = { goods_input_iron_add = 60 goods_input_coal_add = 30 goods_output_steel_add = 90 } }
}
pm_automation_disabled = { }
pm_picks = { building_modifiers = { workforce_scaled = { goods_input_tools_add = 5 goods_output_iron_add = 20 } } }
pm_trade_quantity_high = { building_modifiers = { workforce_scaled = { goods_input_tools_add = 5 } } state_modifiers = { unscaled = { state_trade_quantity_mult = 0.5 } } }
pm_steam_trains = { building_modifiers = { workforce_scaled = { goods_input_coal_add = 5 } } state_modifiers = { workforce_scaled = { state_infrastructure_add = 25 } } }
pm_trade_center = { state_modifiers = { workforce_scaled = { state_weekly_trades_add = 1 state_trade_capacity_add = 10 } } }
""",
    "common/production_method_groups/pmg.txt": """
pmg_base_building_steel_mill = { production_methods = { pm_blister_steel_process pm_bessemer_process } }
pmg_automation_building_steel_mill = { production_methods = { pm_automation_disabled } }
pmg_mining = { production_methods = { pm_picks } }
""",
    "common/buildings/b.txt": """
building_steel_mill = { building_group = bg_heavy_industry unlocking_technologies = { steelworking }
	production_method_groups = { pmg_base_building_steel_mill pmg_automation_building_steel_mill } }
building_iron_mine = { building_group = bg_mining production_method_groups = { pmg_mining } }
building_subsistence_farm = { building_group = bg_subsistence_agriculture production_method_groups = { pmg_mining } }
building_barracks = { building_group = bg_military }
building_port = { building_group = bg_military port = yes potential = { is_coastal = yes } production_method_groups = { pmg_mining } }
""",
    # Skaleneffekt und Infrastrukturbedarf kommen aus den Gebaeudegruppen (vererbt); Subsistenz bekommt beides nie
    "common/company_types/00_c.txt": "company_basic_metalworks = { building_types = { building_steel_mill } }\n",
    "common/building_groups/00_bg.txt": """
bg_manufacturing = { economy_of_scale = yes infrastructure_usage_per_level = 1.5 }
bg_heavy_industry = { parent_group = bg_manufacturing infrastructure_usage_per_level = 2.5 }
bg_extraction = { infrastructure_usage_per_level = 2 }
bg_mining = { parent_group = bg_extraction economy_of_scale = yes }
bg_agriculture = { economy_of_scale = yes infrastructure_usage_per_level = 1 }
bg_subsistence_agriculture = { parent_group = bg_agriculture is_subsistence = yes }
bg_military = { infrastructure_usage_per_level = 0.2 }
""",
    "common/technology/technologies/p.txt": """
steelworking = { era = era_1 category = production unlocking_technologies = { shaft_mining } }
shaft_mining = { era = era_1 category = production modifier = { building_iron_mine_throughput_add = 0.1 } }
bessemer_process = { era = era_2 category = production unlocking_technologies = { steelworking } }
""",
    "common/country_definitions/00_c.txt": 'PRU = { color = { 40 60 110 } country_type = recognized }\nAUS = { color = hsv { 0 1 1 } }\n'
                                           'GER = { color = { 10 10 10 } }\nD00 = { dynamic_country_definition = yes }\n',
    "localization/english/x_l_english.yml": 'l_english:\n pm_blister_steel_process:0 "Blister Steel Process"\n iron:0 "Iron"\n GER: "Germany"\n'
                                           ' building_barracks: "Barracks"\n company_basic_metalworks: "Metalworks Conglomerate"\n',
    "localization/german/x_l_german.yml": 'l_german:\n pm_blister_steel_process:0 "Zementstahl-Verfahren"\n iron:0 "Eisen"\n GER: "Deutschland"\n'
                                          ' building_barracks: "Kaserne"\n company_basic_metalworks: "Metallkonglomerat"\n',
}


class ExtractTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        game = Path(self.tmp.name)
        for rel, text in FILES.items():
            (game / rel).parent.mkdir(parents=True, exist_ok=True)
            (game / rel).write_text(text, encoding="utf-8")
        previous = {"goods": {"iron": {"group": "mine", "icon": "g_iron"}}, "buildings": {}, "methods": {}, "techs": {},
                    "countries": {"PRU": {}, "AUS": {}}, "scale": {"cap": 20}}
        self.data = ex.extract(game, "9.9", previous)

    def tearDown(self):
        self.tmp.cleanup()

    def test_methods(self):
        pm = self.data["methods"]["pm_blister_steel_process"]
        self.assertEqual(pm["in"], {"iron": 40.0, "coal": 30.0})
        self.assertEqual(pm["out"], {"steel": 65.0})
        self.assertEqual(pm["tech"], ["steelworking"])
        self.assertEqual(pm["de"], "Zementstahl-Verfahren")
        # Handel: Menge je Einheit Handelskapazitaet je Ware und Aenderung durch das Verfahren des Handelszentrums
        self.assertEqual(self.data["methods"]["pm_trade_quantity_high"]["tradeQuantityMult"], 0.5)
        self.assertNotIn("tradeQuantityMult", pm)
        self.assertEqual(self.data["goods"]["iron"]["tradedQuantity"], 5.0)
        # Eisenbahn: Infrastruktur je voll besetzter Stufe; Handelszentrum: Handelskapazitaet je voll besetzter Stufe
        self.assertEqual(self.data["methods"]["pm_steam_trains"]["infra"], 25.0)
        self.assertEqual(self.data["methods"]["pm_trade_center"]["tradeCapacity"], 10.0)
        self.assertNotIn("infra", pm)
        self.assertNotIn("tradedQuantity", self.data["goods"]["coal"])

    def test_buildings(self):
        b = self.data["buildings"]
        self.assertNotIn("building_barracks", b)
        self.assertIn("building_barracks", self.data["buildingTypes"], "alle Gebaeudetypen, auch ohne Warenausstoss")
        self.assertIn("building_company_basic_metalworks", self.data["buildingTypes"], "Firmensitz je Firmentyp")
        self.assertIn("building_regional_company_basic_metalworks", self.data["buildingTypes"], "regionaler Firmensitz")
        self.assertEqual(self.data["buildingNames"]["building_barracks"], {"en": "Barracks", "de": "Kaserne"}, "Namen auch ohne Warenausstoss")
        self.assertEqual(self.data["companyNames"]["company_basic_metalworks"]["de"], "Metallkonglomerat")
        self.assertEqual([g["methods"] for g in b["building_steel_mill"]["groups"]],
                         [["pm_blister_steel_process", "pm_bessemer_process"], ["pm_automation_disabled"]])
        self.assertTrue(b["building_steel_mill"]["scale"], "geerbt von bg_manufacturing")
        self.assertTrue(b["building_iron_mine"]["scale"])
        self.assertFalse(b["building_subsistence_farm"]["scale"], "Subsistenz trotz economy_of_scale der Obergruppe")
        self.assertTrue(b["building_port"]["coastal"], "nur in Kuestenstaaten")
        self.assertNotIn("coastal", b["building_iron_mine"])
        # Infrastrukturbedarf je Stufe fuer alle Gebaeudetypen, auch ohne Warenausstoss (Kaserne); Subsistenz belastet nicht
        self.assertEqual(self.data["infraUsage"], {"building_steel_mill": 2.5, "building_iron_mine": 2.0, "building_barracks": 0.2, "building_port": 0.2})

    def test_techs_and_keep(self):
        t = self.data["techs"]
        self.assertEqual(t["bessemer_process"]["era"], 2)
        self.assertTrue(t["shaft_mining"]["relevant"])  # Durchsatz-Effekt
        self.assertEqual(t["shaft_mining"]["effects"], {"building_iron_mine_throughput_add": 0.1})
        self.assertEqual(self.data["goods"]["iron"]["icon"], "g_iron")
        self.assertEqual(self.data["goods"]["iron"]["de"], "Eisen")
        self.assertIn("PRU", self.data["countries"])
        self.assertEqual(self.data["goodsOrder"], ["iron", "coal", "steel", "tools"])
        self.assertEqual(self.data["countries"]["PRU"]["color"], [40, 60, 110])
        self.assertEqual(self.data["countries"]["AUS"]["color"], [255, 0, 0])
        # erst im Spiel gegruendete Laender kommen dazu, dynamische Platzhalter nicht
        self.assertEqual(self.data["countries"]["GER"], {"en": "Germany", "de": "Deutschland", "color": [10, 10, 10]})
        self.assertNotIn("D00", self.data["countries"])


WORLD = {
    "map_data/state_regions/00_x.txt": """
STATE_TEST = {
    id = 7
    naval_exit_id = 3000
    traits = { "state_trait_good_coal" "state_trait_harbor" }
    arable_land = 40
    arable_resources = { "building_wheat_farm" "building_unknown" }
    capped_resources = { building_iron_mine = 12 }
    resource = { type = "building_oil_rig" undiscovered_amount = 30 }
}
STATE_EMPTY = { id = 8 }
sea_x = { }
""",
    "common/state_traits/00_t.txt": """
state_trait_good_coal = { modifier = { building_iron_mine_throughput_add = 0.1 } disabling_technologies = { future } }
state_trait_harbor = { modifier = { state_trade_capacity_mult = 0.15 } }
""",
    "common/defines/00_defines.txt": "NEconomy = { PRICE_RANGE = 0.75 BUY_SELL_DIFF_AT_MAX_FACTOR = 2 # Kommentar\n ECONOMY_OF_SCALE_START_LEVEL = 1 }\n"
                                     "NPops = { DEPENDENT_CONSUMPTION_RATIO = 0.5 }\n",
    "common/building_groups/00_bg.txt": "bg_agriculture = { }\nbg_staple_crops = { parent_group = bg_agriculture }\n",
    "common/static_modifiers/00_code_static_modifiers.txt": """
base_values = {
	building_economy_of_scale_level_cap_add = 20
	state_market_access_price_impact = 0.75
	country_unrelated_add = 3
}
economy_of_scale = { building_throughput_add = 0.01 }
""",
}


class WorldTest(unittest.TestCase):
    def test_states_traits_defines(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for rel, text in WORLD.items():
                (root / rel).parent.mkdir(parents=True, exist_ok=True)
                (root / rel).write_text(text, encoding="utf-8")
            buildings = {"building_iron_mine": {}, "building_wheat_farm": {}, "building_oil_rig": {}}
            w = ex.extract_world([Path(tmp) / "fehlt", root], buildings, {})
        st = w["states"]["STATE_TEST"]
        self.assertEqual(st["capped"], {"building_iron_mine": 12})
        self.assertEqual(st["arable"], 40)
        self.assertTrue(st["coastal"], "Kuestenstaat (naval_exit_id): Hafen moeglich")
        self.assertEqual(st["arableB"], ["building_wheat_farm"])
        self.assertEqual(st["discover"], {"building_oil_rig": {"amount": 0, "undiscovered": 30}})
        self.assertEqual(st["traits"], ["state_trait_good_coal"], "nur Merkmale mit Durchsatz-/Ausstoss-Bonus")
        self.assertNotIn("STATE_EMPTY", w["states"])
        tr = w["stateTraits"]["state_trait_good_coal"]
        self.assertEqual(tr["mods"], {"building_iron_mine_throughput_add": 0.1})
        self.assertEqual(tr["disabledBy"], ["future"])
        self.assertEqual(tr["en"], "Good Coal")
        self.assertEqual(w["defines"], {"priceRange": 0.75, "buySellDiffAtMax": 2.0, "economyOfScaleStartLevel": 1.0, "dependentConsumptionRatio": 0.5})
        self.assertEqual(w["groupParents"], {"bg_staple_crops": "bg_agriculture"})
        self.assertEqual(w["baseValues"], {"economyOfScaleCap": 20.0, "marketAccessPriceImpact": 0.75})
        self.assertEqual(w["scale"], {"cap": 20.0, "perLevel": 0.01, "start": 1.0}, "Skaleneffekt aus den Spieldateien, nicht fest eingetragen")


if __name__ == "__main__":
    unittest.main()
