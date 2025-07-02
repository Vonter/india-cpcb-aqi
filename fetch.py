#!/usr/bin/env python3
import json
import base64
import requests
from pathlib import Path
import time
from typing import Dict, List

def fetch_stations_list() -> bool:
    """Fetch the station list from CPCB API and save as stations.json."""
    url = "https://airquality.cpcb.gov.in/dataRepository/all_india_stationlist"
    payload = "e30="
    
    try:
        print("Fetching station list from CPCB API...")
        response = requests.post(url, data=payload, timeout=30)
        response.raise_for_status()
        
        decoded_response = base64.b64decode(response.text).decode('utf-8')
        
        with open('stations.json', 'w', encoding='utf-8') as f:
            f.write(decoded_response)
        
        print("Station list saved as stations.json")
        return True
        
    except requests.exceptions.RequestException as e:
        print(f"Error fetching station list: {e}")
        return False
    except Exception as e:
        print(f"Error processing station list: {e}")
        return False

def load_stations_data(file_path: str) -> dict:
    """Load and parse the stations JSON file."""
    with open(file_path, 'r', encoding='utf-8') as f:
        return json.load(f)

def create_city_state_mapping(data: dict) -> Dict[str, str]:
    """Create a mapping from city names to their respective states."""
    city_state_map = {}
    
    # Extract city-state mapping from the cities section
    cities = data['dropdown']['cities']
    for state, city_list in cities.items():
        for city_info in city_list:
            city_name = city_info['value']
            city_state_map[city_name] = state
    
    return city_state_map

def create_payload(station_id: str, station_name: str, state: str, city: str, year: str = "2022", frequency: str = "hourly", data_type: str = "stationLevel") -> str:
    """Create base64 encoded payload for the API request."""
    payload_data = {
        "station_id": station_id,
        "station_name": station_name,
        "state": state,
        "city": city,
        "year": year,
        "frequency": frequency,
        "dataType": data_type
    }
    
    # Convert to JSON string and then encode to base64
    json_string = json.dumps(payload_data)
    encoded_payload = base64.b64encode(json_string.encode('utf-8')).decode('utf-8')
    
    return encoded_payload

def make_api_request(payload: str, station_id: str, year: str) -> bool:
    """Make POST request to the API and save response."""
    # Create directory structure
    output_dir = Path(f"raw/{station_id}")
    output_dir.mkdir(parents=True, exist_ok=True)
    
    # Check if file already exists
    output_file = output_dir / f"{year}.json"
    if output_file.exists():
        print(f"Skipping {station_id} for {year} (already exists)")
        return True
      
    # Add small delay to reduce load on the server
    time.sleep(1)

    url = "https://airquality.cpcb.gov.in/dataRepository/file_Path"
    headers = {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'}

    try:
        response = requests.post(url, data=payload, headers=headers, timeout=30)
        response.raise_for_status()
        
        # Base64 decode the response
        decoded_response = base64.b64decode(response.text).decode('utf-8')

        # Save response
        with open(output_file, 'w', encoding='utf-8') as f:
            f.write(decoded_response)
        
        print(f"Saved data for {station_id} ({year}) to {output_file}")
        return True
        
    except requests.exceptions.RequestException as e:
        print(f"Error fetching data for {station_id} ({year}): {e}")
        return False

def main():
    """Main function to process all stations."""
    # First, fetch the latest station list
    if not fetch_stations_list():
        print("Failed to fetch station list. Exiting.")
        return
    
    # Load stations data
    print("Loading stations data...")
    data = load_stations_data('stations.json')
    
    # Create city-state mapping
    print("Creating city-state mapping...")
    city_state_map = create_city_state_mapping(data)
    
    # Get all stations
    stations = data['dropdown']['stations']
    
    # Years to process
    years = [str(year) for year in range(2005, 2026)]  # 2005 to 2025 inclusive
    
    processed = 0
    successful = 0
    failed = 0
    
    # Process each year
    for year in years:
   
        # Process each city and its stations
        for city, station_list in stations.items():
            # Get state for this city
            state = city_state_map.get(city, "Unknown")
            
            if state == "Unknown":
                print(f"Warning: Could not find state for city '{city}', skipping...")
                continue
            
            print(f"\nProcessing {len(station_list)} stations in {city}, {state} for {year}...")
            
            # Process each station in the city
            for station in station_list:
                station_id = station['value']
                station_name = station['label']
                
                print(f"Processing {station_id}: {station_name} ({year})")
                
                # Create payload
                payload = create_payload(station_id, station_name, state, city, year)
                
                # Make API request
                success = make_api_request(payload, station_id, year)
                
                if success:
                    successful += 1
                else:
                    failed += 1
                
                processed += 1
                
                # Progress update
                if processed % 50 == 0:
                    print(f"Progress: {processed} requests processed")

if __name__ == "__main__":
    main()